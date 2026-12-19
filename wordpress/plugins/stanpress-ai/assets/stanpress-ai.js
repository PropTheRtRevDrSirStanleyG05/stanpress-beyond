/**
 * StanPress AI by STANBEYOND — client-side Pseudo-AI for static sites.
 *
 * Web-standard port of the portable mechanisms from Synthexis KeimKern
 * Studio's Chimera+Pseudo-AI (MIT, Stanley Garland): BM25 retrieval
 * (pseudo_ai.rs: k1=1.5, b=0.75, same idf), HDC hypervectors + bundle +
 * cosine, CfC liquid neurons and the DEQ damped fixed-point solver
 * (pseudo_brain.rs / gpu_pseudo.rs CPU reference formulas, DIM=32,
 * dense_init closed form), grammar_fix and Damerau-Levenshtein spell
 * suggestions (pseudo_ai.rs). Extractive QA/summarization, n-gram
 * completion and keyword suggestion are built on those mechanisms.
 *
 * Honest scope: this is the portable subset. The full Synthexis stack
 * (seeded Chimera recurrence, GGUF runtime, GPU kernels, corpus-scale
 * retrieval) does not run in a static page and is not claimed here.
 *
 * No server, no API keys, no network except fetching the site's own
 * knowledge.json next to this script. Works on static hosting and,
 * with an inlined knowledge pack, from file://.
 *
 * GPL-2.0-or-later (part of StanPress Beyond); ported mechanisms MIT.
 */
(function (global) {
	'use strict';

	var DIM = 32;
	var INDEX_VERSION = 1;

	/* ---------------------------------------------------------- text */

	function norm(q) {
		return String(q || '').toLowerCase().replace(/\s+/g, ' ').trim();
	}
	/** pseudo_ai.rs words(): norm + split on non-alphanumeric. */
	function words(q) {
		return norm(q).split(/[^a-z0-9\u00C0-\uFFFF]+/i).filter(Boolean);
	}
	/** pseudo_brain.rs tokenize(). */
	function tokenize(text) {
		return String(text || '').toLowerCase().split(/[^a-z0-9\u00C0-\uFFFF]+/i).filter(Boolean);
	}

	var STOP = {};
	('the a an and or of to in is are was were be been for on with as by at from ' +
	 'it its this that these those i you he she we they my your his her our their ' +
	 'what when where who whom how why which can could do does did is are will would ' +
	 'about into over under more most other some such only also than too very just')
		.split(' ').forEach(function (w) { STOP[w] = true; });

	function contentWords(text) {
		return words(text).filter(function (w) { return !STOP[w] && w.length > 1; });
	}

	function splitSentences(text) {
		var clean = String(text || '').replace(/\s+/g, ' ').trim();
		if (!clean) return [];
		var parts = clean.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) || [clean];
		return parts.map(function (s) { return s.trim(); }).filter(function (s) { return s.length > 2; });
	}

	/** Strip HTML to readable text (tags, script/style removed). */
	function htmlToText(html) {
		var s = String(html || '');
		s = s.replace(/<head[\s\S]*?<\/head>/gi, ' ');
		s = s.replace(/<!--[\s\S]*?-->/g, ' ');
		s = s.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ');
		s = s.replace(/<\/(p|div|section|article|li|h[1-6]|tr|blockquote|pre)>/gi, '\n');
		s = s.replace(/<br\s*\/?>/gi, '\n');
		s = s.replace(/<[^>]+>/g, ' ');
		s = s.replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
			.replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'");
		return s.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
	}

	function extractTitle(html, fallback) {
		var m = String(html || '').match(/<title[^>]*>([\s\S]*?)<\/title>/i) ||
			String(html || '').match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
		return m ? htmlToText(m[1]).trim() || fallback : fallback;
	}

	/* ---------------------------------------------------------- BM25 */
	/* Faithful port of pseudo_ai.rs Bm25 (k1=1.5, b=0.75). */

	function Bm25() {
		this.docs = [];
		this.tf = [];
		this.df = Object.create(null);
		this.avgLen = 0;
	}
	Bm25.prototype.add = function (doc) {
		var toks = words(doc);
		var tf = Object.create(null);
		toks.forEach(function (t) { tf[t] = (tf[t] || 0) + 1; });
		for (var k in tf) this.df[k] = (this.df[k] || 0) + 1;
		this.docs.push(String(doc));
		this.tf.push(tf);
		var total = 0;
		this.tf.forEach(function (m) { for (var key in m) total += m[key]; });
		this.avgLen = total / Math.max(1, this.docs.length);
	};
	Bm25.prototype.search = function (q) {
		var k1 = 1.5, b = 0.75, nDocs = this.docs.length, self = this;
		var qWords = words(q);
		var scores = [];
		this.tf.forEach(function (tf, i) {
			var len = 0;
			for (var key in tf) len += tf[key];
			var score = 0;
			qWords.forEach(function (w) {
				var f = tf[w] || 0;
				if (!f) return;
				var df = self.df[w] || 0;
				var idf = Math.log((nDocs - df + 0.5) / (df + 0.5) + 1.0);
				score += idf * f * (k1 + 1.0) /
					(f + k1 * (1.0 - b + b * len / Math.max(1.0, self.avgLen)));
			});
			if (score > 0) scores.push([i, score]);
		});
		scores.sort(function (a, c) { return c[1] - a[1]; });
		return scores;
	};

	/* ------------------------------------------- HDC + CfC + DEQ brain */
	/* pseudo_brain.rs: DIM=32, dense_init, token_hv (FNV-1a + splitmix),
	 * bundle/cosine; gpu_pseudo.rs cpu_cfc_step / cpu_deq_solve. */

	function sigmoid(x) { return 1 / (1 + Math.exp(-x)); }
	function denseInit(i, scale) {
		return (Math.sin(i * 0.618034) + Math.cos(i * 0.31831)) * 0.5 * scale;
	}
	var MASK64 = (1n << 64n) - 1n;
	function tokenHv(token) {
		var h = 0xcbf29ce484222325n;
		var bytes = new TextEncoder().encode(token);
		for (var n = 0; n < bytes.length; n++) {
			h ^= BigInt(bytes[n]);
			h = (h * 0x100000001b3n) & MASK64;
		}
		var v = new Float32Array(DIM);
		for (var i = 0; i < DIM; i++) {
			var z = (h + BigInt(i) * 0x9e3779b97f4a7c15n) & MASK64;
			z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
			v[i] = (z >> 63n) === 0n ? 1 : -1;
		}
		return v;
	}
	function bundle(text) {
		var toks = tokenize(text);
		var v = new Float32Array(DIM);
		if (!toks.length) return v;
		toks.forEach(function (t) {
			var hv = tokenHv(t);
			for (var i = 0; i < DIM; i++) v[i] += hv[i];
		});
		var normV = 0;
		for (var i = 0; i < DIM; i++) normV += v[i] * v[i];
		normV = Math.max(1e-6, Math.sqrt(normV));
		for (var j = 0; j < DIM; j++) v[j] /= normV;
		return v;
	}
	function cosine(a, b) {
		var s = 0;
		for (var i = 0; i < DIM; i++) s += a[i] * b[i];
		return s;
	}

	function Cfc() {
		this.state = new Float32Array(DIM);
		this.w = new Float32Array(DIM * DIM);
		for (var i = 0; i < DIM * DIM; i++) this.w[i] = denseInit(i + 104729, 0.3);
	}
	Cfc.prototype.step = function (input, dt, gateScale) {
		var next = new Float32Array(DIM);
		for (var i = 0; i < DIM; i++) {
			var drive = input[i];
			for (var j = 0; j < DIM; j++) drive += this.w[i * DIM + j] * input[j];
			var tau = 0.1 + 2.0 * sigmoid(drive * gateScale);
			var decay = Math.exp(-dt / tau);
			next[i] = decay * this.state[i] + (1 - decay) * Math.tanh(drive);
		}
		this.state = next;
		return this.state;
	};

	function Deq() {
		this.w = new Float32Array(DIM * DIM);
		for (var i = 0; i < DIM * DIM; i++) this.w[i] = denseInit(i + 1299709, 0.22);
		this.lastIterations = 0;
		this.lastResidual = 0;
	}
	Deq.prototype.solve = function (input, budget) {
		var z = Float32Array.from(input);
		budget = Math.max(1, Math.min(32, budget || 8));
		for (var k = 0; k < budget; k++) {
			var next = new Float32Array(DIM);
			for (var i = 0; i < DIM; i++) {
				var s = input[i];
				for (var j = 0; j < DIM; j++) s += this.w[i * DIM + j] * z[j];
				next[i] = 0.5 * z[i] + 0.5 * Math.tanh(s);
			}
			var residual = 0;
			for (var m = 0; m < DIM; m++) residual += Math.abs(next[m] - z[m]);
			residual /= DIM;
			z = next;
			this.lastIterations = k + 1;
			this.lastResidual = residual;
			if (residual < 1e-5) break;
		}
		return z;
	};

	/**
	 * The executive-brain rerank: bundle query+chunk hypervectors, run
	 * them through CfC (context retention across the conversation) and
	 * DEQ (fixed-point refinement), return a similarity bonus. This is
	 * the CfC+DEQ bottleneck every answer path passes through, as in
	 * Synthexis — retrieval proposes, the brain disposes.
	 */
	function Brain() {
		this.cfc = new Cfc();
		this.deq = new Deq();
		this.titans = null; // lazy: 32KB resident, allocated on process()
		this.esn = null;
		this.hyper = null;
		this.calibration = null;
	}
	/** CentralExecutive::process bottleneck (pseudo_brain.rs): bundle ->
	 * hypernetwork modulation -> CfC/Titans/ESN ensemble -> DEQ latent ->
	 * active-inference uncertainty -> surprise-gated Titans write. */
	Brain.prototype.process = function (query, retrieved) {
		if (!this.titans) {
			this.titans = new TitansMemory();
			this.esn = new EsnRls();
			this.hyper = new Hypernetwork();
			this.calibration = new Calibration();
		}
		var x = bundle(query);
		var task = x.slice(0, 16);
		var modulation = this.hyper.modulate(task);
		var cfcState = this.cfc.step(x, 1.0, modulation.cfcGate);
		var titansRead = this.titans.read(x);
		var esnPred = this.esn.predict(x);
		var input = new Float32Array(DIM);
		for (var i = 0; i < DIM; i++) {
			input[i] = 0.5 * cfcState[i] + 0.25 * titansRead[i] + 0.25 * esnPred[i];
		}
		var latent = this.deq.solve(input, modulation.deqBudget);
		var inference = activeInference([cfcState, titansRead, esnPred, latent], !!retrieved);
		var surprise = this.titans.write(x, latent, modulation.titansGate);
		return {
			latent: latent, route: modulation.route,
			uncertainty: inference.uncertainty, action: inference.action,
			surprise: surprise, deqIterations: this.deq.lastIterations,
			deqResidual: this.deq.lastResidual,
		};
	};
	Brain.prototype.think = function (text) {
		var hv = bundle(text);
		var state = this.cfc.step(hv, 1.0, 1.0);
		return this.deq.solve(state, 8);
	};
	Brain.prototype.similarity = function (queryText, chunkText) {
		return cosine(bundle(queryText), bundle(chunkText));
	};

	/* ------------------------------------------------ grammar + spell */
	/* pseudo_ai.rs grammar_fix + edit_distance (Damerau-Levenshtein). */

	function editDistance(a, b) {
		var d = [];
		for (var i = 0; i <= a.length; i++) { d.push([i]); }
		for (var j = 0; j <= b.length; j++) d[0][j] = j;
		for (var x = 1; x <= a.length; x++) {
			for (var y = 1; y <= b.length; y++) {
				var cost = a[x - 1] === b[y - 1] ? 0 : 1;
				d[x][y] = Math.min(d[x - 1][y] + 1, d[x][y - 1] + 1, d[x - 1][y - 1] + cost);
				if (x > 1 && y > 1 && a[x - 1] === b[y - 2] && a[x - 2] === b[y - 1]) {
					d[x][y] = Math.min(d[x][y], d[x - 2][y - 2] + 1);
				}
			}
		}
		return d[a.length][b.length];
	}

	function grammarFix(text) {
		var out = [];
		String(text || '').split(/\s+/).filter(Boolean).forEach(function (w) {
			var prev = out[out.length - 1];
			if (prev && prev.toLowerCase() === w.toLowerCase() && /^[a-z\u00C0-\uFFFF]+$/i.test(w)) return;
			out.push(w);
		});
		var s = out.join(' ');
		[[' a apple', ' an apple'], [' a hour', ' an hour'], [' a honest', ' an honest'],
		 [' an university', ' a university'], [' an user', ' a user'], [' an one', ' a one']]
			.forEach(function (pair) { s = s.split(pair[0]).join(pair[1]); });
		[',', '.', '!', '?', ';', ':'].forEach(function (p) { s = s.split(' ' + p).join(p); });
		var cs = s.split('');
		if (cs.length) cs[0] = cs[0].toUpperCase();
		for (var i = 1; i < cs.length; i++) {
			if (cs[i - 1] === ' ' && i >= 2 && '.!?'.indexOf(cs[i - 2]) !== -1) {
				cs[i] = cs[i].toUpperCase();
			}
		}
		return cs.join('');
	}

	/* ------------------------------------------------ knowledge index */

	/**
	 * Build a versioned knowledge pack from documents:
	 * [{url, title, text, source:'site'|'knowledge-pack'}]. Chunked by
	 * paragraph/sentence windows so retrieval cites precise passages.
	 */
	function chunkText(text, maxChars) {
		maxChars = maxChars || 700;
		var paras = String(text || '').split(/\n+/).map(function (p) { return p.trim(); }).filter(Boolean);
		var chunks = [];
		var current = '';
		function flush() { if (current.trim()) chunks.push(current.trim()); current = ''; }
		paras.forEach(function (para) {
			var sentences = splitSentences(para);
			if (!sentences.length) sentences = [para];
			sentences.forEach(function (sentence) {
				if (current && (current.length + sentence.length + 1) > maxChars) flush();
				current += (current ? ' ' : '') + sentence;
				if (current.length >= maxChars) flush();
			});
		});
		flush();
		return chunks;
	}

	function buildIndex(documents, options) {
		options = options || {};
		var chunks = [];
		(documents || []).forEach(function (doc) {
			chunkText(doc.text, options.maxChars).forEach(function (text) {
				chunks.push({
					url: doc.url || '',
					title: doc.title || doc.url || 'Untitled',
					source: doc.source || 'site',
					text: text,
				});
			});
		});
		return {
			version: INDEX_VERSION,
			generator: 'stanpress-ai',
			siteName: options.siteName || '',
			builtAt: options.builtAt || null,
			chunks: chunks,
		};
	}

	function KnowledgeBase(index) {
		this.index = index || { version: INDEX_VERSION, chunks: [] };
		this.chunks = this.index.chunks || [];
		this.bm25 = new Bm25();
		var self = this;
		this.chunks.forEach(function (c) { self.bm25.add(c.title + ' ' + c.text); });
		this.brain = new Brain();
		this.vocab = Object.create(null);
		this.chunks.forEach(function (c) {
			contentWords(c.text).forEach(function (w) { self.vocab[w] = (self.vocab[w] || 0) + 1; });
		});
	}
	KnowledgeBase.prototype.search = function (query, limit) {
		var self = this;
		var thought = this.brain.think(query);
		return this.bm25.search(query).slice(0, (limit || 5) * 3).map(function (hit) {
			var chunk = self.chunks[hit[0]];
			// CfC+DEQ bottleneck: hypervector similarity to the refined
			// query state adjusts, never replaces, the BM25 score.
			var bonus = cosine(thought, bundle(chunk.title + ' ' + chunk.text));
			return { chunk: chunk, score: hit[1] + Math.max(0, bonus), bm25: hit[1] };
		}).sort(function (a, b) { return b.score - a.score; }).slice(0, limit || 5);
	};

	/**
	 * Extractive grounded answer: best sentences from top chunks, with
	 * citations. Declines honestly below the evidence threshold.
	 */
	/** Corpus MC bonus (pseudo_corpus.rs): support=0.5*coverage+
	 * 0.3*choice-doc+0.2*phrase, bonus=conf*(-1+4*support) clamp[-1,3],
	 * negated stem x-0.7. Site KB stands in for the SimpleWiki corpus. */
	KnowledgeBase.prototype.mcBonus = function (question, choice) {
		var qTerms = contentWords(question);
		var cTerms = contentWords(choice).filter(function (w) {
			return qTerms.indexOf(w) === -1;
		}).slice(0, 12);
		if (!cTerms.length || !this.chunks.length) return 0;
		var hits = this.search(question, 10);
		if (!hits.length) return 0;
		var top = hits[0].bm25 || 1;
		var confidence = top / (top + 3);
		var coverage = 0;
		cTerms.forEach(function (term) {
			var best = 0;
			hits.forEach(function (hit) {
				var weight = Math.pow((hit.bm25 || 0) / top, 3);
				var text = (hit.chunk.title + ' ' + hit.chunk.text).toLowerCase();
				var tf = text.split(term).length - 1;
				if (tf) best = Math.max(best, weight * tf / (tf + 1.5));
			});
			coverage += Math.min(1, best);
		});
		coverage /= cTerms.length;
		var choiceHits = this.search(choice, 5);
		var choiceDoc = 0;
		if (choiceHits.length) {
			var docText = (choiceHits[0].chunk.title + ' ' + choiceHits[0].chunk.text).toLowerCase();
			var qCov = qTerms.length
				? qTerms.filter(function (w) { return docText.indexOf(w) !== -1; }).length / qTerms.length
				: 0;
			choiceDoc = qCov;
		}
		var phrase = 0;
		var phraseText = norm(choice);
		if (phraseText.length >= 3) {
			hits.slice(0, 8).forEach(function (hit) {
				var weight = Math.pow((hit.bm25 || 0) / top, 3);
				if (norm(hit.chunk.title).indexOf(phraseText) !== -1) phrase = Math.max(phrase, weight);
				else if (norm(hit.chunk.title + ' ' + hit.chunk.text).indexOf(phraseText) !== -1) {
					phrase = Math.max(phrase, 0.85 * weight);
				}
			});
		}
		var support = Math.min(1, Math.max(0, 0.5 * coverage + 0.3 * choiceDoc + 0.2 * phrase));
		var bonus = confidence * (-1 + 4 * support);
		if (/\b(not|never|except|false|incorrect)\b/.test(norm(question))) bonus *= -0.7;
		bonus = Math.min(3, Math.max(-1, bonus));
		// pseudo_kb.rs tables (lazy module): fact/commonsense bonuses.
		if (global.StanPressAIKB) {
			bonus += global.StanPressAIKB.kbBonus(question, choice) +
				global.StanPressAIKB.commonsenseBonus(question, choice);
		}
		return bonus;
	};
	/** MC solver: parse (A)..(D) choices, score by corpus bonus through
	 * the CfC+DEQ bottleneck (Brain.process), self-consistency vote. */
	KnowledgeBase.prototype.solveMc = function (question) {
		var matches = [...String(question).matchAll(/\(?([A-D])[).]\s*([^()]+?)(?=\(?[A-D][).]|$)/g)];
		var choices = matches.map(function (m) {
			return { letter: m[1], text: m[2].trim().replace(/[?]+$/, '') };
		}).filter(function (c) { return c.text; });
		if (choices.length < 2) return null;
		var stem = String(question).slice(0, matches[0].index).trim();
		var decision = this.brain.process(stem || question, true);
		var self = this;
		var scored = choices.map(function (c) {
			return { letter: c.letter, text: c.text, bonus: self.mcBonus(stem, c.text) };
		}).sort(function (a, b) { return b.bonus - a.bonus; });
		var margin = scored[0].bonus - (scored[1] ? scored[1].bonus : 0);
		var vote = voteAnswers('multiple-choice', scored.slice(0, 3).map(function (c) {
			return 'Answer: ' + c.letter;
		}));
		return {
			answered: true, mechanism: 'mc-corpus-bonus',
			text: 'Answer: (' + scored[0].letter + ') ' + scored[0].text,
			citations: this.search(stem + ' ' + scored[0].text, 2).map(function (h) {
				return { url: h.chunk.url, title: h.chunk.title, source: h.chunk.source };
			}),
			confidence: Math.min(0.97, Math.max(0.42, 0.42 + 0.10 * margin +
				(vote.strictMajority ? 0.12 : 0))),
			scores: scored, uncertainty: decision.uncertainty,
		};
	};

	KnowledgeBase.prototype.answer = function (question, options) {
		options = options || {};
		// Reasoning module (lazy): math/symbolic payloads first.
		if (global.StanPressAIReason && global.StanPressAIReason.answer) {
			var reasoned = global.StanPressAIReason.answer(question, this);
			if (reasoned) {
				this.brain.process(question, true);
				return reasoned;
			}
		}
		if (global.StanPressAISymbolic && global.StanPressAISymbolic.answer) {
			var sym = global.StanPressAISymbolic.answer(question);
			if (sym) { this.brain.process(question, true);
				return typeof sym === 'string' ? { answered: true, mechanism: 'symbolic', text: sym, citations: [], confidence: 0.9 } : sym; }
		}
		if (global.StanPressAIML) {
			var mlAns = null;
			['moreMlAnswer','nlpAnswer','sweepMlAnswer','multimodalAnswer'].forEach(function (fn) {
				if (!mlAns && global.StanPressAIML[fn]) { try { mlAns = global.StanPressAIML[fn](question); } catch (e) { mlAns = null; } }
			});
			if (mlAns) { this.brain.process(question, true);
				return typeof mlAns === 'string' ? { answered: true, mechanism: 'ml', text: mlAns, citations: [], confidence: 0.85 } : mlAns; }
		}
		if (global.StanPressAIKB && global.StanPressAIKB.factAnswer) {
			var fact = global.StanPressAIKB.factAnswer(question);
			if (fact) { this.brain.process(question, true);
				return { answered: true, mechanism: 'kb-fact',
					text: typeof fact === 'string' ? fact : (fact.text || fact.answer || String(fact)),
					citations: [], confidence: 0.92 }; }
		}
		if (global.StanPressAIFluency) {
			var fl = global.StanPressAIFluency;
			if (/\b(write|compose|essay|article|explain in detail|long[- ]form|opinion)\b/i.test(question) && fl.composeLongForm) {
				var lf = fl.composeLongForm(question, this.chunks || []);
				if (lf) { this.brain.process(question, true);
					return { answered: true, mechanism: 'longform',
						text: typeof lf === 'string' ? lf : lf.text, citations: (lf && lf.citations) || [], confidence: 0.7 }; }
			}
			if (fl.answerConversational) {
				var conv = fl.answerConversational(question, []);
				if (conv && conv.text && conv.confidence >= 0.6) {
					this.brain.process(question, true);
					return { answered: true, mechanism: 'conversational', text: conv.text,
						citations: [], confidence: conv.confidence };
				}
			}
		}
		if (parseableAnswerKind(question) === 'multiple-choice' ||
			/\([A-D]\)/.test(question)) {
			var mc = this.solveMc(question);
			if (mc) return mc;
		}
		var hits = this.search(question, options.limit || 4);
		var qWords = contentWords(question);
		// Evidence threshold: at least one content word of the question
		// must actually occur in a retrieved passage (stopword-only BM25
		// hits are not evidence).
		var hasEvidence = hits.some(function (hit) {
			var text = (hit.chunk.title + ' ' + hit.chunk.text).toLowerCase();
			return qWords.some(function (w) { return text.indexOf(w) !== -1; });
		});
		if (!hits.length || hits[0].bm25 <= 0 || !hasEvidence) {
			return {
				answered: false,
				text: 'I could not find that in this website\'s knowledge pack. ' +
					'Try rephrasing, or browse the site pages linked below.',
				citations: [],
				confidence: 0,
			};
		}
		var picked = [];
		var citations = [];
		var seenUrl = {};
		hits.forEach(function (hit) {
			var sentences = splitSentences(hit.chunk.text);
			var scored = sentences.map(function (sentence) {
				var sWords = contentWords(sentence);
				var overlap = qWords.filter(function (w) { return sWords.indexOf(w) !== -1; }).length;
				return { sentence: sentence, overlap: overlap };
			}).sort(function (a, b) { return b.overlap - a.overlap; });
			var best = scored[0];
			if (best && (best.overlap > 0 || picked.length === 0)) {
				if (picked.indexOf(best.sentence) === -1) picked.push(best.sentence);
			}
			if (!seenUrl[hit.chunk.url]) {
				seenUrl[hit.chunk.url] = true;
				citations.push({ url: hit.chunk.url, title: hit.chunk.title, source: hit.chunk.source });
			}
		});
		var coverage = qWords.length
			? qWords.filter(function (w) {
				return picked.join(' ').toLowerCase().indexOf(w) !== -1;
			}).length / qWords.length
			: 0;
		return {
			answered: true,
			text: picked.slice(0, 3).join(' '),
			citations: citations.slice(0, 4),
			confidence: Math.min(1, 0.35 + coverage * 0.65),
		};
	};

	/* --------------------------------------------------- summarize */

	function summarize(text, maxSentences) {
		maxSentences = maxSentences || 3;
		var sentences = splitSentences(htmlToText(text));
		if (sentences.length <= maxSentences) return sentences.join(' ');
		var bm25 = new Bm25();
		sentences.forEach(function (s) { bm25.add(s); });
		var centroid = bundle(sentences.join(' '));
		var brain = new Brain();
		var thought = brain.think(sentences.slice(0, 5).join(' '));
		var freq = Object.create(null);
		contentWords(sentences.join(' ')).forEach(function (w) { freq[w] = (freq[w] || 0) + 1; });
		var scored = sentences.map(function (sentence, i) {
			var ws = contentWords(sentence);
			var tfScore = ws.reduce(function (sum, w) { return sum + (freq[w] || 0); }, 0) /
				Math.max(1, ws.length);
			var hvScore = cosine(centroid, bundle(sentence)) + cosine(thought, bundle(sentence));
			var positionBonus = i === 0 ? 0.6 : (i < 3 ? 0.3 : 0);
			return { sentence: sentence, i: i, score: tfScore + hvScore + positionBonus };
		});
		return scored.sort(function (a, b) { return b.score - a.score; })
			.slice(0, maxSentences)
			.sort(function (a, b) { return a.i - b.i; })
			.map(function (s) { return s.sentence; }).join(' ');
	}

	/* ------------------------------------------- editor assistance */

	var COMMON = ('the of and a an in is it you that he was for on are as with his they at be this ' +
		'have from or one had by word but not what all were we when your can said there use each ' +
		'which she do how their if will up other about out many then them these so some her would ' +
		'make like him into time has look two more write go see number no way could people my than ' +
		'first water been call who oil its now find long down day did get come made may part over ' +
		'new sound take only little work know place year live me back give most very after thing ' +
		'our just name good sentence man think say great where help through much before line right ' +
		'too mean old any same tell boy follow came want show also around form three small set put ' +
		'end does another well large must big even such because turn here why ask went men read need ' +
		'land different home us move try kind hand picture again change off play spell air away animal ' +
		'house point page letter mother answer found study still learn should world high every near ' +
		'add food between own below country plant last school father keep tree never start city earth ' +
		'eye light thought head under story saw left few while along might close something seem next ' +
		'hard open example begin life always those both paper together got group often run website ' +
		'page site content welcome home about contact services products blog news article guide ' +
		'download free online information community ministry church faith music video film book').split(' ');

	/**
	 * Autocorrect suggestions: grammar_fix rewrite (if different) plus
	 * per-word spelling candidates from site vocabulary + common words,
	 * ranked by Damerau-Levenshtein distance then frequency. Nothing is
	 * auto-applied — the editor UI offers accept/dismiss.
	 */
	function autocorrect(text, vocab) {
		var dictionary = Object.create(null);
		COMMON.forEach(function (w) { dictionary[w] = (dictionary[w] || 0) + 1; });
		if (vocab) for (var k in vocab) dictionary[k] = (dictionary[k] || 0) + vocab[k] * 2;
		var suggestions = [];
		var fixed = grammarFix(text);
		if (fixed !== String(text || '').trim()) {
			suggestions.push({ kind: 'grammar', original: String(text || ''), replacement: fixed,
				reason: 'Grammar/spacing (Synthexis grammar_fix)' });
		}
		var seen = {};
		words(text).forEach(function (w) {
			if (w.length < 4 || dictionary[w] || seen[w] || /^\d+$/.test(w)) return;
			if (/s$/.test(w) && dictionary[w.slice(0, -1)]) return; // plural/3rd-person
			seen[w] = true;
			var candidates = [];
			for (var candidate in dictionary) {
				if (Math.abs(candidate.length - w.length) > 2) continue;
				var dist = editDistance(w, candidate);
				if (dist <= 2) candidates.push({ word: candidate, dist: dist, freq: dictionary[candidate] });
			}
			candidates.sort(function (a, b) {
				return a.dist - b.dist || b.freq - a.freq;
			});
			if (candidates.length) {
				suggestions.push({ kind: 'spelling', original: w,
					replacement: candidates[0].word,
					alternatives: candidates.slice(1, 4).map(function (c) { return c.word; }),
					reason: 'Possible spelling' });
			}
		});
		return suggestions;
	}

	/**
	 * Autofill: n-gram continuation learned from the site knowledge +
	 * current document. Returns up to `limit` candidate continuations.
	 */
	function completions(prefixText, corpusTexts, limit) {
		var tail = words(prefixText).slice(-3);
		if (!tail.length) return [];
		var next = Object.create(null);
		(corpusTexts || []).forEach(function (corpus) {
			var ws = words(corpus);
			for (var i = 0; i < ws.length - 1; i++) {
				for (var n = Math.min(3, tail.length); n >= 1; n--) {
					var match = true;
					for (var j = 0; j < n; j++) {
						if (ws[i - n + 1 + j] !== tail[tail.length - n + j]) { match = false; break; }
					}
					if (match && i + 1 < ws.length) {
						var phrase = ws.slice(i + 1, i + 7).join(' ');
						next[phrase] = (next[phrase] || 0) + n * n;
						break;
					}
				}
			}
		});
		return Object.keys(next).sort(function (a, b) { return next[b] - next[a]; })
			.slice(0, limit || 3);
	}

	/** Title/heading/tag suggestions from document + site vocabulary. */
	function suggestMeta(text, vocab) {
		var freq = Object.create(null);
		contentWords(text).forEach(function (w) {
			if (w.length > 3) freq[w] = (freq[w] || 0) + 1;
		});
		var keywords = Object.keys(freq).sort(function (a, b) { return freq[b] - freq[a]; });
		var firstSentence = splitSentences(text)[0] || '';
		var title = firstSentence.replace(/[.!?]+$/, '').split(/\s+/).slice(0, 9).join(' ');
		if (title) title = title.charAt(0).toUpperCase() + title.slice(1);
		var headings = [];
		for (var i = 0; i + 1 < keywords.length && headings.length < 3; i += 2) {
			headings.push(cap(keywords[i]) + ' and ' + cap(keywords[i + 1]));
		}
		return {
			title: title,
			tags: keywords.slice(0, 8),
			headings: headings,
			summary: summarize(text, 2),
		};
		function cap(w) { return w.charAt(0).toUpperCase() + w.slice(1); }
	}

	/* --------------------------------- Titans / ESN+RLS / hypernetwork */
	/* pseudo_brain.rs + gpu_pseudo.rs CPU refs. DIM=32, RESERVOIR=64,
	 * TITANS_HIDDEN=64, TASK_DIM=16. */

	function TitansMemory() {
		this.w1 = new Float32Array(64 * DIM);
		this.w2 = new Float32Array(DIM * 64);
		for (var i = 0; i < 64 * DIM; i++) this.w1[i] = denseInit(i, 0.35);
		for (var j = 0; j < DIM * 64; j++) this.w2[j] = denseInit(j + 7919, 0.35);
		this.momentum = new Float32Array(4096);
		this.updates = 0; this.skipped = 0;
	}
	TitansMemory.prototype.hidden = function (x) {
		var h = new Float32Array(64);
		for (var j = 0; j < 64; j++) {
			var s = 0;
			for (var i = 0; i < DIM; i++) s += this.w1[j * DIM + i] * x[i];
			h[j] = s * sigmoid(s); // SiLU (cpu_titans_read)
		}
		return h;
	};
	TitansMemory.prototype.read = function (x) {
		var h = this.hidden(x);
		var y = new Float32Array(DIM);
		for (var i = 0; i < DIM; i++) {
			var s = 0;
			for (var j = 0; j < 64; j++) s += this.w2[i * 64 + j] * h[j];
			y[i] = s;
		}
		return y;
	};
	/** Surprise-gated write; gradient step on w2 only. Returns MSE. */
	TitansMemory.prototype.write = function (x, target, gate) {
		var y = this.read(x);
		var surprise = 0;
		for (var i = 0; i < DIM; i++) surprise += (y[i] - target[i]) * (y[i] - target[i]);
		surprise /= DIM;
		if (surprise < gate) { this.skipped++; return surprise; }
		var h = this.hidden(x);
		var eta = 0.9, theta = 0.05, alpha = 0.001, off = 2048;
		for (var r = 0; r < DIM; r++) {
			for (var c = 0; c < 64; c++) {
				var idx = r * 64 + c;
				var grad = (y[r] - target[r]) * h[c] / DIM;
				this.momentum[off + idx] = eta * this.momentum[off + idx] - theta * grad;
				this.w2[idx] = (1 - alpha) * this.w2[idx] + this.momentum[off + idx];
			}
		}
		this.updates++;
		return surprise;
	};

	function EsnRls() {
		this.state = new Float32Array(64);
		this.readout = new Float32Array(DIM * 64);
		this.p = new Float32Array(64 * 64);
		for (var i = 0; i < 64; i++) this.p[i * 64 + i] = 100.0;
		this.lambda = 0.99;
	}
	EsnRls.prototype.step = function (x) {
		var next = new Float32Array(64);
		for (var j = 0; j < 64; j++) {
			var rec = 0.6 * this.state[j] + 0.25 * this.state[(j + 63) % 64] -
				0.15 * this.state[(j + 57) % 64];
			var inp = 0;
			for (var i = 0; i < DIM; i += 4) inp += denseInit(j * DIM + i, 0.8) * x[i];
			next[j] = Math.tanh(rec + inp);
		}
		this.state = next;
		return next;
	};
	EsnRls.prototype.predict = function (x) {
		var s = this.step(x);
		var out = new Float32Array(DIM);
		for (var i = 0; i < DIM; i++) {
			var sum = 0;
			for (var j = 0; j < 64; j++) sum += this.readout[i * 64 + j] * s[j];
			out[i] = sum;
		}
		return out;
	};
	/** RLS train; returns pre-update MSE (pseudo_brain.rs EsnRls::train). */
	EsnRls.prototype.train = function (x, target) {
		var s = this.step(x);
		var ps = new Float32Array(64);
		for (var a = 0; a < 64; a++) {
			var sum = 0;
			for (var b = 0; b < 64; b++) sum += this.p[a * 64 + b] * s[b];
			ps[a] = sum;
		}
		var denom = this.lambda;
		for (var d = 0; d < 64; d++) denom += s[d] * ps[d];
		var k = new Float32Array(64);
		for (var e = 0; e < 64; e++) k[e] = ps[e] / denom;
		var err = 0;
		for (var i = 0; i < DIM; i++) {
			var pred = 0;
			for (var j = 0; j < 64; j++) pred += this.readout[i * 64 + j] * s[j];
			var ei = target[i] - pred;
			err += ei * ei;
			for (var m = 0; m < 64; m++) this.readout[i * 64 + m] += ei * k[m];
		}
		var sp = new Float32Array(64); // P^T s
		for (var u = 0; u < 64; u++) {
			var t = 0;
			for (var v = 0; v < 64; v++) t += this.p[v * 64 + u] * s[v];
			sp[u] = t;
		}
		for (var r = 0; r < 64; r++) {
			for (var c = 0; c < 64; c++) {
				this.p[r * 64 + c] = (this.p[r * 64 + c] - k[r] * sp[c]) / this.lambda;
			}
		}
		return err / DIM;
	};

	function Hypernetwork() {
		this.w = new Float32Array(8 * 16);
		for (var i = 0; i < 128; i++) this.w[i] = denseInit(i + 15485863, 0.6);
	}
	Hypernetwork.prototype.modulate = function (task) {
		var out = new Float32Array(8);
		for (var r = 0; r < 8; r++) {
			var s = 0;
			for (var c = 0; c < 16; c++) s += this.w[r * 16 + c] * task[c];
			out[r] = Math.tanh(s);
		}
		var route = [0, 0, 0, 0], sum = 0;
		for (var i = 0; i < 4; i++) { route[i] = Math.exp(out[4 + i]); sum += route[i]; }
		for (var j = 0; j < 4; j++) route[j] /= sum;
		return {
			cfcGate: 0.5 + sigmoid(out[0]),
			deqBudget: out[1] > 0.5 ? 24 : (out[1] > -0.2 ? 8 : 3),
			titansGate: 0.0005 + 0.008 * sigmoid(out[2]),
			route: route,
		};
	};

	/** JEPA-MCTS depth-2 UCB search (pseudo_brain.rs JepaMcts). */
	function jepaMcts(root, rounds, expand, value) {
		var children = expand(root);
		if (!children.length) return null;
		var nodes = children.map(function (text) {
			return { text: text, visits: 1, value: value(text) };
		});
		for (var round = 1; round < rounds; round++) {
			var total = nodes.reduce(function (s, n) { return s + n.visits; }, 0);
			var best = null, bestUcb = -Infinity;
			nodes.forEach(function (n) {
				var ucb = n.value / Math.max(n.visits, 1) +
					1.41 * Math.sqrt(Math.log(Math.max(total, 1)) / Math.max(n.visits, 1));
				if (ucb >= bestUcb) { bestUcb = ucb; best = n; } // Rust max_by: last-max
			});
			best.visits++;
			best.value += value(best.text);
		}
		var winner = null;
		nodes.forEach(function (n) {
			if (!winner || n.visits >= winner.visits) winner = n;
		});
		return winner.text;
	}

	/** Ensemble uncertainty + active-inference action (pseudo_brain.rs). */
	function activeInference(ensemble, retrieved) {
		if (!ensemble.length) return { uncertainty: 1.0, action: 'EscalateTier' };
		var mean = new Float32Array(DIM);
		ensemble.forEach(function (e) {
			for (var i = 0; i < DIM; i++) mean[i] += e[i] / ensemble.length;
		});
		var variance = 0;
		ensemble.forEach(function (e) {
			var s = 0;
			for (var i = 0; i < DIM; i++) s += (e[i] - mean[i]) * (e[i] - mean[i]);
			variance += (s / DIM) / ensemble.length;
		});
		var uncertainty = Math.min(1, Math.max(0, Math.sqrt(variance) * 3.0));
		var action = uncertainty < 0.15 ? 'AnswerFast'
			: !retrieved ? 'RetrieveInternal'
			: uncertainty < 0.6 ? 'QueryTools' : 'EscalateTier';
		return { uncertainty: uncertainty, action: action };
	}

	/** Confidence calibration bins (pseudo_brain.rs Calibration). */
	function Calibration() { this.bins = Array.from({ length: 10 }, function () { return [0, 0]; }); }
	Calibration.prototype.bin = function (conf) {
		return Math.min(Math.floor(Math.min(0.999, Math.max(0, conf)) * 10), 9);
	};
	Calibration.prototype.record = function (conf, correct) {
		var b = this.bin(conf);
		this.bins[b][0]++;
		if (correct) this.bins[b][1]++;
	};
	Calibration.prototype.calibrate = function (conf, uncertainty) {
		var bin = this.bins[this.bin(conf)];
		var observed = (bin[1] + 1) / (bin[0] + 2);
		var weight = Math.min(bin[0] / (bin[0] + 20), 0.8);
		var base = conf * (1 - weight) + observed * weight;
		return Math.min(0.999, Math.max(0.01,
			base * (1 - 0.25 * Math.min(1, Math.max(0, uncertainty || 0)))));
	};
	Calibration.prototype.ece = function () {
		var total = this.bins.reduce(function (s, b) { return s + b[0]; }, 0);
		if (!total) return 0;
		var self = this;
		return this.bins.reduce(function (s, b, i) {
			return b[0] ? s + (b[0] / total) * Math.abs((i + 0.5) / 10 - b[1] / b[0]) : s;
		}, 0);
	};

	/* ---------------- self-consistency (pseudo_self_consistency.rs) */

	function parseableAnswerKind(prompt) {
		var p = String(prompt || '').toLowerCase();
		if (['which option', 'which choice', 'multiple choice', 'choose one', 'select one']
			.some(function (s) { return p.indexOf(s) !== -1; })) return 'multiple-choice';
		if (['yes or no', 'true or false', 'answer yes/no', 'answer yes or no']
			.some(function (s) { return p.indexOf(s) !== -1; })) return 'boolean';
		if (['answer with only a number', 'answer with a number', 'numeric answer',
			'number only', 'give only the number', 'return only a number', 'as a number',
			'how many', 'how much', 'what percentage', 'calculate', 'compute', 'evaluate']
			.some(function (s) { return p.indexOf(s) !== -1; })) return 'number';
		var digits = p.match(/\d+/g) || [];
		if (digits.length >= 2 && /[+*/^%]/.test(p)) return 'number';
		if (digits.length >= 2 && /\d-/.test(p)) return 'number';
		return null;
	}
	function canonicalNumber(raw) {
		var s = String(raw).trim().replace(/^[`$()[\]{};:]+|[`$()[\]{};:]+$/g, '')
			.replace(/,/g, '').replace(/−/g, '-');
		var pct = /%$/.test(s);
		if (pct) s = s.slice(0, -1);
		var v = Number(s);
		if (s === '' || !isFinite(v)) {
			if (/\.$/.test(s)) v = Number(s.slice(0, -1));
			if (!isFinite(v)) return null;
		}
		var out = v.toFixed(12).replace(/0+$/, '').replace(/\.$/, '');
		if (out === '-0' || out === '') out = '0';
		return out + (pct ? '%' : '');
	}
	function extractAnswer(kind, candidate) {
		var text = String(candidate || '');
		if (text.length > 32768) return null;
		var lines = text.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
		var tail = null;
		for (var i = lines.length - 1; i >= 0 && tail === null; i--) {
			var lower = lines[i].toLowerCase();
			var markers = ['final answer:', 'answer:', 'result:', 'choice:'];
			for (var m = 0; m < markers.length; m++) {
				var at = lower.lastIndexOf(markers[m]);
				if (at !== -1) { tail = lines[i].slice(at + markers[m].length).trim(); break; }
			}
		}
		if (tail === null) {
			var boxed = text.match(/\\boxed\{([^}]*)\}/);
			tail = boxed ? boxed[1] : (lines[lines.length - 1] || '');
		}
		var inner = tail.match(/\\boxed\{([^}]*)\}/);
		if (inner) tail = inner[1];
		if (kind === 'number') return canonicalNumber(tail);
		if (kind === 'boolean') {
			var clean = tail.replace(/^[*`"'( )[\]:.,;]+|[*`"'( )[\]:.,;]+$/g, '').toLowerCase();
			var first = clean.split(/\s+/)[0].replace(/[^a-z]/g, '');
			if (first === 'yes' || first === 'true') return 'true';
			if (first === 'no' || first === 'false') return 'false';
			var phrases = [['answer is yes', 'true'], ['answer: yes', 'true'],
				['answer is no', 'false'], ['answer: no', 'false']];
			for (var p = 0; p < phrases.length; p++) {
				if (text.toLowerCase().indexOf(phrases[p][0]) !== -1) return phrases[p][1];
			}
			return null;
		}
		if (kind === 'multiple-choice') {
			var up = tail.toUpperCase();
			['THE ANSWER IS ', 'ANSWER IS ', 'OPTION ', 'CHOICE '].forEach(function (pre) {
				if (up.indexOf(pre) === 0) up = up.slice(pre.length);
			});
			up = up.replace(/^[*`"'( )[\]{}:.,;]+|[*`"'( )[\]{}:.,;]+$/g, '').trim();
			return /^[A-D]$/.test(up) ? up : null;
		}
		return null;
	}
	function voteAnswers(kind, candidates) {
		var groups = new Map();
		var parseable = 0;
		candidates.forEach(function (cand, i) {
			var ans = extractAnswer(kind, cand);
			if (ans === null) return;
			parseable++;
			if (!groups.has(ans)) groups.set(ans, { answer: ans, votes: 0, firstIndex: i });
			groups.get(ans).votes++;
		});
		var ranked = [...groups.values()].sort(function (a, b) {
			return b.votes - a.votes || a.firstIndex - b.firstIndex;
		});
		var winner = ranked[0] || null;
		var strict = !!winner && winner.votes * 2 > candidates.length;
		return {
			kind: kind, parseableSamples: parseable,
			selectedIndex: strict ? winner.firstIndex : 0,
			answer: strict ? winner.answer : null,
			votes: winner ? winner.votes : 0,
			strictMajority: strict,
		};
	}

	/* ---------------- LZ/NCD + ID3 classification (pseudo_ai.rs) */

	/** Greedy LZ77 length: window 4096, max match 18, min 3, lit 2, match 3. */
	function lzLen(text) {
		var s = String(text || '');
		var cost = 0, i = 0;
		while (i < s.length) {
			var best = 0;
			var start = Math.max(0, i - 4096);
			for (var j = start; j < i; j++) {
				var len = 0;
				while (len < 18 && i + len < s.length && s[j + len] === s[i + len]) len++;
				if (len > best) best = len;
			}
			if (best >= 3) { cost += 3; i += best; }
			else { cost += 2; i++; }
		}
		return cost;
	}
	function ncd(a, b) {
		var la = lzLen(a), lb = lzLen(b), lab = lzLen(String(a) + String(b));
		return (lab - Math.min(la, lb)) / Math.max(1, Math.max(la, lb));
	}

	/** ID3 decision tree over categorical k=v features (pseudo_ai.rs). */
	function trainTree(rows) {
		// rows: [{features:{k:v}, label}]
		function entropy(subset) {
			var counts = {};
			subset.forEach(function (r) { counts[r.label] = (counts[r.label] || 0) + 1; });
			var e = 0;
			for (var k in counts) {
				var p = counts[k] / subset.length;
				e -= p * Math.log2(p);
			}
			return e;
		}
		function majority(subset) {
			var counts = {};
			subset.forEach(function (r) { counts[r.label] = (counts[r.label] || 0) + 1; });
			return Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; })[0];
		}
		function build(subset, keys) {
			var label = majority(subset);
			if (subset.every(function (r) { return r.label === label; }) || !keys.length) {
				return { label: label };
			}
			var base = entropy(subset), bestKey = null, bestGain = 0;
			keys.forEach(function (key) {
				var groups = {};
				subset.forEach(function (r) {
					var v = r.features[key];
					(groups[v] = groups[v] || []).push(r);
				});
				var rest = 0;
				for (var v in groups) rest += (groups[v].length / subset.length) * entropy(groups[v]);
				var gain = base - rest;
				if (gain > bestGain) { bestGain = gain; bestKey = key; }
			});
			if (!bestKey) return { label: label };
			var branches = {};
			var groups2 = {};
			subset.forEach(function (r) {
				var v = r.features[bestKey];
				(groups2[v] = groups2[v] || []).push(r);
			});
			for (var v2 in groups2) {
				branches[v2] = build(groups2[v2], keys.filter(function (k) { return k !== bestKey; }));
			}
			return { key: bestKey, branches: branches, label: label };
		}
		var keys = rows.length ? Object.keys(rows[0].features) : [];
		var tree = build(rows, keys);
		return {
			tree: tree,
			classify: function (features) {
				var node = tree;
				while (node.key) {
					node = node.branches[features[node.key]] || { label: node.label };
				}
				return { label: node.label, confidence: 0.9 };
			},
		};
	}
	/** Compression classification fallback: nearest exemplar by NCD. */
	function classifyByCompression(text, exemplars) {
		// exemplars: [{label, text}]; accept NCD<0.95, margin>0.02.
		var scored = exemplars.map(function (e) {
			return { label: e.label, ncd: ncd(text, e.text) };
		}).sort(function (a, b) { return a.ncd - b.ncd; });
		if (!scored.length) return null;
		var second = scored.find(function (s) { return s.label !== scored[0].label; });
		var margin = second ? second.ncd - scored[0].ncd : 1;
		if (scored[0].ncd >= 0.95 || margin <= 0.02) return null;
		return { label: scored[0].label, confidence: Math.min(0.6 + margin, 0.95), ncd: scored[0].ncd };
	}

	/* ---------------- extractive QA span (conversational.rs) */

	function extractiveQa(context, question) {
		var sentences = splitSentences(context).filter(function (s) {
			return words(s).length >= 3;
		});
		var qTerms = contentWords(question);
		if (!sentences.length || !qTerms.length) return null;
		var best = null;
		sentences.forEach(function (sentence) {
			var sTerms = contentWords(sentence);
			var overlap = qTerms.filter(function (w) { return sTerms.indexOf(w) !== -1; }).length;
			var score = overlap / Math.sqrt(qTerms.length) / Math.sqrt(Math.max(1, sTerms.length));
			if (!best || score > best.score) best = { sentence: sentence, score: score };
		});
		if (!best || best.score < 0.18) return null;
		var q = norm(question);
		var span = null;
		if (/^who\b/.test(q)) {
			var caps = best.sentence.match(/\b[A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+)*/g) || [];
			caps = caps.filter(function (c) { return best.sentence.indexOf(c) > 0; });
			if (caps.length) span = caps.sort(function (a, b) { return b.length - a.length; })[0];
		} else if (/^when\b/.test(q)) {
			var when = best.sentence.match(
				/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:,\s*\d{4})?|\b(1[0-9]{3}|20[0-9]{2})\b/);
			if (when) span = when[0];
		} else if (/^how (many|much)\b/.test(q)) {
			var noun = qTerms[qTerms.length - 1];
			var near = best.sentence.match(new RegExp('(\\d[\\d,.]*)\\s+' + noun, 'i'));
			var anyNum = best.sentence.match(/\d[\d,.]*/);
			span = near ? near[1] : (anyNum ? anyNum[0] : null);
		} else if (/^where\b/.test(q)) {
			var where = best.sentence.match(/\b(?:in|at|from)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)/);
			if (where) span = where[1];
		}
		var confidence = Math.min(0.55 + best.score, 0.95);
		return span
			? { answer: span, sentence: best.sentence, score: best.score, confidence: confidence }
			: { answer: best.sentence, sentence: best.sentence, score: best.score, confidence: confidence * 0.9 };
	}

	/* --------------------------------------------------------- UI */

	function el(tag, className, text) {
		var node = document.createElement(tag);
		if (className) node.className = className;
		if (text != null) node.textContent = text;
		return node;
	}

	var CSS = [
		'.spai{font-family:system-ui,sans-serif;color:#1c2430}',
		'.spai-log{display:flex;flex-direction:column;gap:10px;max-height:55vh;overflow:auto;padding:12px;border:1px solid #d8dee8;border-radius:12px;background:#fff}',
		'.spai-msg{padding:10px 12px;border-radius:12px;max-width:88%;line-height:1.45;white-space:pre-wrap}',
		'.spai-user{align-self:flex-end;background:#1d4ed8;color:#fff}',
		'.spai-bot{align-self:flex-start;background:#eef2f7}',
		'.spai-cites{font-size:.85em;margin-top:6px}',
		'.spai-cites a{color:#1d4ed8}',
		'.spai-form{display:flex;gap:8px;margin-top:10px}',
		'.spai-input{flex:1;padding:10px 12px;border:1px solid #b9c4d4;border-radius:10px;font:inherit}',
		'.spai-btn{padding:10px 16px;border:0;border-radius:10px;background:#1d4ed8;color:#fff;font:inherit;cursor:pointer}',
		'.spai-note{font-size:.85em;color:#5b6b7f;margin-top:8px}',
		'.spai-fab{position:fixed;right:16px;bottom:16px;z-index:99999;border:0;border-radius:999px;padding:12px 18px;background:#14213d;color:#fff;font:600 14px system-ui,sans-serif;cursor:pointer;box-shadow:0 6px 24px rgba(0,0,0,.25)}',
		'.spai-panel{position:fixed;right:16px;bottom:72px;z-index:99999;width:min(380px,calc(100vw - 32px));background:#fff;border:1px solid #d8dee8;border-radius:16px;box-shadow:0 16px 48px rgba(0,0,0,.25);padding:14px}',
		'.spai-panel h2{margin:0 0 8px;font-size:16px}',
		'.spai-quick{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}',
		'.spai-chip{border:1px solid #b9c4d4;background:#fff;border-radius:999px;padding:6px 12px;cursor:pointer;font:inherit;font-size:.9em}',
	].join('\n');

	function injectCss() {
		if (document.getElementById('stanpress-ai-css')) return;
		var style = el('style');
		style.id = 'stanpress-ai-css';
		style.textContent = CSS;
		document.head.appendChild(style);
	}

	function renderAnswer(container, result) {
		var msg = el('div', 'spai-msg spai-bot', result.text);
		if (result.citations && result.citations.length) {
			var cites = el('div', 'spai-cites', 'Sources: ');
			result.citations.forEach(function (cite, i) {
				if (i) cites.appendChild(document.createTextNode(' · '));
				var a = el('a', null, cite.title || cite.url);
				a.href = cite.url;
				cites.appendChild(a);
			});
			msg.appendChild(cites);
		}
		container.appendChild(msg);
		container.scrollTop = container.scrollHeight;
		return msg;
	}

	/** Full chat UI (the standard AI Chat page). */
	function mountChat(root, kb, options) {
		options = options || {};
		injectCss();
		root.classList.add('spai');
		var log = el('div', 'spai-log');
		log.setAttribute('aria-live', 'polite');
		var greeting = options.greeting ||
			'Hi! Ask me anything about this website. I answer from the site\'s own ' +
			'knowledge pack, entirely in your browser — nothing is sent anywhere.';
		log.appendChild(el('div', 'spai-msg spai-bot', greeting));
		var form = el('form', 'spai-form');
		var input = el('input', 'spai-input');
		input.type = 'text';
		input.placeholder = 'Ask about this website…';
		input.setAttribute('aria-label', 'Ask about this website');
		var button = el('button', 'spai-btn', 'Ask');
		button.type = 'submit';
		form.appendChild(input);
		form.appendChild(button);
		form.addEventListener('submit', function (event) {
			event.preventDefault();
			var q = input.value.trim();
			if (!q) return;
			input.value = '';
			log.appendChild(el('div', 'spai-msg spai-user', q));
			ensureReasonModule(q).then(function () {
				renderAnswer(log, kb.answer(q));
			});
		});
		root.appendChild(log);
		root.appendChild(form);
		root.appendChild(el('p', 'spai-note',
			'StanPress AI by STANBEYOND · Chimera+Pseudo-AI, client-side · answers cite their sources'));
		return { log: log, input: input };
	}

	/** Tiny per-page chat box: summarize this page + ask about it. */
	function mountWidget(kb, options) {
		options = options || {};
		injectCss();
		var fab = el('button', 'spai-fab', options.label || 'Ask AI');
		fab.setAttribute('aria-haspopup', 'dialog');
		var panel = el('section', 'spai-panel spai');
		panel.hidden = true;
		panel.setAttribute('role', 'dialog');
		panel.setAttribute('aria-label', 'Ask about this page');
		panel.appendChild(el('h2', null, 'Ask about this page'));
		var quick = el('div', 'spai-quick');
		var summarizeBtn = el('button', 'spai-chip', 'Summarize this page');
		quick.appendChild(summarizeBtn);
		panel.appendChild(quick);
		var chatRoot = el('div');
		panel.appendChild(chatRoot);
		var chat = mountChat(chatRoot, kb, {
			greeting: 'I can summarize this page or answer questions about this website.',
		});
		function pageText() {
			var main = document.querySelector('main, article') || document.body;
			return main.innerText || main.textContent || '';
		}
		summarizeBtn.addEventListener('click', function () {
			chat.log.appendChild(el('div', 'spai-msg spai-user', 'Summarize this page'));
			renderAnswer(chat.log, {
				text: summarize(pageText(), 3) || 'This page has too little text to summarize.',
				citations: [{ url: location.href, title: document.title || 'This page' }],
			});
		});
		fab.addEventListener('click', function () {
			panel.hidden = !panel.hidden;
			if (!panel.hidden) chat.input.focus();
		});
		document.body.appendChild(panel);
		document.body.appendChild(fab);
		return { fab: fab, panel: panel };
	}

	/* ------------------------------------------------------ loading */

	function scriptBase() {
		var script = document.currentScript ||
			document.querySelector('script[src*="stanpress-ai"]');
		if (script && script.src) return script.src.replace(/[^/]*$/, '');
		return '';
	}

	/**
	 * Load knowledge.json next to this script (or window.STANPRESS_AI_KNOWLEDGE
	 * inlined for file://), then mount chat page and/or widget per
	 * data attributes: <div data-stanpress-ai-chat>, body[data-stanpress-ai-widget].
	 */
	var moduleLoading = {};
	function loadModule(file, globalName) {
		if (global[globalName]) return Promise.resolve(true);
		if (typeof document === 'undefined') return Promise.resolve(false);
		if (!moduleLoading[file]) {
			moduleLoading[file] = new Promise(function (resolve) {
				var script = document.createElement('script');
				script.src = scriptBase() + file;
				script.onload = function () { resolve(true); };
				script.onerror = function () { resolve(false); };
				document.head.appendChild(script);
			});
		}
		return moduleLoading[file];
	}
	/** Lazy-load only the modules a question needs; retrieval-only
	 * visitors never pay for KB/fluency/symbolic/ML tables. Paths are
	 * relative to this script, so GitHub Pages project subpaths and
	 * Cloudflare Pages custom domains both resolve. */
	function ensureModules(question) {
		var jobs = [];
		var q = String(question || '');
		if (/(\d\s*[-+*/%^]\s*\d|%\s+of|\bof\s+\d|choose\s+\d|dung:|dsep:|consecutive|together|\bkm\b|\bc to f\b)/i.test(q))
			jobs.push(loadModule('stanpress-ai-reason.js', 'StanPressAIReason'));
		if (/^[a-z][a-z0-9-]*:/i.test(q.trim()) || /\b(sat|walksat|smt|datalog|knapsack|hungarian|stable matching|vickrey)\b/i.test(q))
			jobs.push(loadModule('stanpress-ai-symbolic.js', 'StanPressAISymbolic'));
		if (/^(ml|nlp|media|image|audio|table|chart|forecast|anomaly|cluster|classify|stem|readability):/i.test(q.trim()))
			jobs.push(loadModule('stanpress-ai-ml.js', 'StanPressAIML'));
		// Chat-shaped questions: KB facts + fluency/intent/long-form.
		jobs.push(loadModule('stanpress-ai-kb.js', 'StanPressAIKB'));
		jobs.push(loadModule('stanpress-ai-fluency.js', 'StanPressAIFluency'));
		return Promise.all(jobs).then(function () { return true; });
	}
	function ensureReasonModule(question) { return ensureModules(question); }

	function autoInit() {
		var chatRoot = document.querySelector('[data-stanpress-ai-chat]');
		var wantWidget = (document.body && document.body.hasAttribute('data-stanpress-ai-widget')) ||
			document.documentElement.hasAttribute('data-stanpress-ai-widget');
		if (!chatRoot && !wantWidget) return Promise.resolve(null);
		var start = function (index) {
			var kb = new KnowledgeBase(index);
			if (chatRoot) mountChat(chatRoot, kb);
			if (wantWidget) mountWidget(kb);
			return kb;
		};
		if (global.STANPRESS_AI_KNOWLEDGE) return Promise.resolve(start(global.STANPRESS_AI_KNOWLEDGE));
		var url = (document.body && document.body.getAttribute('data-stanpress-ai-knowledge')) ||
			document.documentElement.getAttribute('data-stanpress-ai-knowledge') ||
			(scriptBase() + 'knowledge.json');
		return fetch(url).then(function (r) {
			if (!r.ok) throw new Error('knowledge pack HTTP ' + r.status);
			return r.json();
		}).then(start).catch(function () {
			// Offline/file:// without inlined pack: widget still summarizes
			// the current page; chat declines honestly.
			return start({ version: INDEX_VERSION, chunks: [] });
		});
	}

	var api = {
		version: '0.3.0',
		INDEX_VERSION: INDEX_VERSION,
		norm: norm, words: words, tokenize: tokenize, contentWords: contentWords,
		splitSentences: splitSentences, htmlToText: htmlToText, extractTitle: extractTitle,
		Bm25: Bm25, Brain: Brain, Cfc: Cfc, Deq: Deq,
		tokenHv: tokenHv, bundle: bundle, cosine: cosine,
		editDistance: editDistance, grammarFix: grammarFix,
		chunkText: chunkText, buildIndex: buildIndex, KnowledgeBase: KnowledgeBase,
		summarize: summarize, autocorrect: autocorrect,
		completions: completions, suggestMeta: suggestMeta,
		mountChat: mountChat, mountWidget: mountWidget, autoInit: autoInit,
		TitansMemory: TitansMemory, EsnRls: EsnRls, Hypernetwork: Hypernetwork,
		jepaMcts: jepaMcts, activeInference: activeInference, Calibration: Calibration,
		parseableAnswerKind: parseableAnswerKind, extractAnswer: extractAnswer,
		voteAnswers: voteAnswers, lzLen: lzLen, ncd: ncd,
		trainTree: trainTree, classifyByCompression: classifyByCompression,
		extractiveQa: extractiveQa, ensureReasonModule: ensureReasonModule, ensureModules: ensureModules,
	};
	global.StanPressAI = api;
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	if (typeof document !== 'undefined' && document.readyState !== 'loading') {
		// Defer so host pages can set STANPRESS_AI_KNOWLEDGE first.
		setTimeout(function () { autoInit(); }, 0);
	} else if (typeof document !== 'undefined') {
		document.addEventListener('DOMContentLoaded', function () { autoInit(); });
	}
})(typeof window !== 'undefined' ? window : globalThis);
