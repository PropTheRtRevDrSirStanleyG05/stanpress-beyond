/**
 * Orion-Synthexis fluency/intent module (lazy-loaded) by STANBEYOND.
 *
 * Faithful JS ports of Synthexis KeimKern Studio (MIT) mechanisms:
 * natural-language intent routing (natural_intent.rs — 57 intents
 * in the Rust INTENTS table, scored candidates, ROUTE_MIN_CONF /
 * ROUTE_MARGIN anti-hijack guards), conversational tiers
 * (conversational.rs — HDC-512 centroid + compression-NCD intent
 * classifier, sentiment lexicon, topic lexicon, slot-filling
 * forms, TF-IDF retrieval dialogue over verified QA, order-2
 * Markov dialogue, and the deep_answer layer (entity/fact
 * memory, follow-ups/backchannel, empathy, persona
 * consistency, topic shifts, clarification/correction, advice
 * frameworks, recap — wired into respond() where Rust does,
 * after vague-referent clarification, then conversation-summary
 * and context-passage extractive QA in Rust order, before
 * retrieval; payload summarize:/paraphrase:/context: branches and
 * the extractive summary/QA/paraphrase mechanisms themselves are
 * ported here too), fluency layer
 * (pseudo_fluency.rs — seeded vary/compose, extractive cited
 * long-form stitching, constrained Markov, fuzzy intent,
 * naturalness metrics), gap-closure composition
 * (pseudo_longform.rs — grounded long-form/opinion argument
 * graph/multi-hop triple chains/analogy/factuality checker/
 * code-generation templates (22 tasks x python/rust/js) +
 * self-critique revision, honest scaffold when ungrounded), and
 * constrained generation (pseudo_generation.rs — weighted PCFG
 * and finite-state transducer generation with backtracking).
 *
 * Determinism: where Rust uses randomness it is already seeded
 * (xorshift64* Rng, FNV-1a hash seeds); this port reproduces
 * those streams exactly with BigInt u64 arithmetic, so a given
 * seed yields the same output as the Rust mechanism. Seeds may
 * be numbers or strings (strings are FNV-1a hashed, as Rust
 * hash_seed does for text salts).
 *
 * Honest scope: nothing here invents facts. Long-form without
 * sources is an analytic scaffold that says so; paraphrase with
 * nothing safe to change declines (null); conversational answers
 * are templates/forms/retrieved verified answers or null.
 *
 * GPL-2.0-or-later (part of StanPress Beyond); mechanisms MIT.
 */
(function (global) {
	'use strict';

	/* -------------------------------------------------- u64 / RNG */
	/* pseudo_fluency.rs Rng + hash_seed; pseudo_generation.rs Rng
	 * is the same xorshift64* stream. BigInt keeps u64 exact. */
	var MASK64 = (1n << 64n) - 1n;
	function toU64(seed) {
		if (typeof seed === 'bigint') return seed & MASK64;
		if (typeof seed === 'string') return hashSeed(seed);
		if (typeof seed === 'number' && isFinite(seed)) return BigInt(Math.trunc(seed)) & MASK64;
		return 0n;
	}
	function hashSeed(s) {
		var h = 0xcbf29ce484222325n;
		var bytes = new TextEncoder().encode(String(s == null ? '' : s));
		for (var i = 0; i < bytes.length; i++) {
			h ^= BigInt(bytes[i]);
			h = (h * 0x100000001b3n) & MASK64;
		}
		return h;
	}
	function Rng(seed) { this.state = (toU64(seed) ^ 0x9E3779B97F4A7C15n | 1n) & MASK64; }
	Rng.prototype.nextU64 = function () {
		var x = this.state;
		x ^= (x << 13n) & MASK64; x &= MASK64;
		x ^= x >> 7n;
		x ^= (x << 17n) & MASK64; x &= MASK64;
		this.state = x;
		return x;
	};
	Rng.prototype.below = function (n) {
		return n === 0 ? 0 : Number(this.nextU64() % BigInt(n));
	};
	Rng.prototype.chance = function (p) {
		return Number(this.nextU64() % 10000n) / 10000 < p;
	};
	Rng.prototype.pick = function (xs) { return xs[this.below(xs.length)]; };

	/* ------------------------------------------------------ text */
	function lower(s) { return String(s == null ? '' : s).toLowerCase(); }
	function trimEndChars(s, chars) {
		s = String(s);
		while (s.length && chars.indexOf(s[s.length - 1]) >= 0) s = s.slice(0, -1);
		return s;
	}
	function wordCount(s) {
		var t = String(s).trim();
		return t ? t.split(/\s+/).length : 0;
	}
	function titleFirst(s) {
		s = String(s);
		return s ? s[0].toUpperCase() + s.slice(1) : s;
	}
	function titleCase(s) {
		return String(s).split(/\s+/).filter(Boolean).map(function (w) {
			return w[0].toUpperCase() + w.slice(1).toLowerCase();
		}).join(' ');
	}
	/* Knowledge chunks arrive as strings or {text|content,title,
	 * url,question,answer} objects (core knowledge-pack shape). */
	function chunkText(c) {
		if (c == null) return '';
		if (typeof c === 'string') return c;
		return String(c.text || c.content || c.answer || '');
	}
	function chunkTitle(c, i) {
		if (c && typeof c === 'object') return String(c.title || c.url || c.source || ('source ' + (i + 1)));
		return 'source ' + (i + 1);
	}
	function chunkTexts(chunks) {
		return (chunks || []).map(chunkText).filter(function (t) { return t.trim(); });
	}

	/* ============================================================
	 * natural_intent.rs — 57-intent natural-language router.
	 * Rewrites a natural request into the canonical explicit shape
	 * an owning mechanism accepts; answers nothing itself, never
	 * invents a payload (user's own text verbatim). Candidates are
	 * scored; winner must clear ROUTE_MIN_CONF and beat the best
	 * different intent by ROUTE_MARGIN, else decline (null).
	 * ============================================================ */
	var ROUTE_MIN_CONF = 0.80;
	var ROUTE_MARGIN = 0.06;
	var INTENTS = [
		'spell', 'grammar', 'lint', 'format-code', 'typecheck', 'test-output',
		'citations', 'extract', 'template', 'macro', 'search-local', 'dictionary',
		'knowledge-graph', 'calendar', 'contacts', 'rule-engine', 'classify',
		'json-validate', 'math', 'units', 'dates', 'planner', 'anomalies',
		'forecast', 'recommend', 'language', 'topics', 'kmeans', 'pca',
		'pagerank', 'shortest-path', 'ppm', 'program-synthesis', 'regex-synthesis',
		'sat', 'smt', 'tictactoe', 'expert-system', 'workflow', 'sql', 'music',
		'chemistry', 'edges', 'template-match', 'fingerprint', 'clean-csv',
		'chart', 'physics', 'summarize', 'paraphrase', 'form', 'fsm-dialogue',
		'web-search', 'weather', 'fetch-url', 'read-file', 'send-email',
	];
	var TARGET_NAMES = { Pseudo: 'pseudo-ai', PseudoMore: 'pseudo-ai-more', Dialogue: 'dialogue', Tool: 'tool-plan' };

	function stripCi(s, pat) {
		if (s.length < pat.length) return null;
		var head = s.slice(0, pat.length);
		return /^[\x00-\x7F]*$/.test(head) && head.toLowerCase() === pat.toLowerCase()
			? s.slice(pat.length) : null;
	}
	function afterAny(s, pats) {
		var sorted = pats.slice().sort(function (a, b) { return b.length - a.length; });
		for (var i = 0; i < sorted.length; i++) {
			var r = stripCi(s, sorted[i]);
			if (r !== null) return r;
		}
		return null;
	}
	function unwrapWrappers(q) {
		var s = String(q).trim();
		for (;;) {
			var next = afterAny(s, [
				'could you please ', 'can you please ', 'would you please ',
				'could you ', 'can you ', 'would you ', 'will you ',
				'i need you to ', 'i want you to ', "i'd like you to ",
				'i would like you to ', 'help me to ', 'help me ',
				'go ahead and ', 'please ', 'kindly ', 'hey, ', 'hey ',
				'hi, ', 'hello, ', 'tell me ', 'show me ',
			]);
			if (next !== null && next.trim()) s = next.replace(/^\s+/, '');
			else return s;
		}
	}
	function cleanPayload(p) {
		var s = String(p).trim().replace(/^:+/, '').trim();
		var leads = ['the following text', 'the following code', 'the following sentence',
			'the following passage', 'the following', 'this text', 'this code',
			'this sentence', 'this passage'];
		for (var i = 0; i < leads.length; i++) {
			var rest = stripCi(s, leads[i]);
			if (rest !== null) {
				rest = rest.replace(/^\s+/, '');
				if (rest[0] === ':') { s = rest.slice(1).trim(); break; }
			}
		}
		if (s.length > 2 && ((s[0] === '"' && s[s.length - 1] === '"') ||
			(s[0] === "'" && s[s.length - 1] === "'"))) s = s.slice(1, -1);
		return s.trim();
	}
	function payloadAfter(s, pats) {
		var rest = afterAny(s, pats);
		if (rest === null) return null;
		var p = cleanPayload(rest);
		return p ? p : null;
	}
	function numList(p) {
		var toks = String(p).split(/[,\s]+/).filter(Boolean);
		if (toks.length < 3) return null;
		var out = toks.map(Number);
		return out.every(isFinite) && toks.every(function (t) { return /^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t); }) ? out : null;
	}
	function isDateToken(t) {
		var p = t.split('-');
		return p.length === 3 && p[0].length === 4 && p.every(function (x) { return /^\d+$/.test(x); });
	}
	function findDate(s) {
		var toks = String(s).split(/[\s,?]+/);
		for (var i = 0; i < toks.length; i++) if (isDateToken(toks[i])) return toks[i];
		return null;
	}
	function kvPairs(p) {
		return String(p).split(/\s+/).filter(function (t) {
			var i = t.indexOf('=');
			return i > 0 && i < t.length - 1 && /^[\w]+$/.test(t.slice(0, i));
		}).map(function (t) { return t.replace(/,+$/, ''); });
	}
	function pushRoute(out, intent, target, canonical, confidence, reason) {
		out.push({ intent: intent, target: TARGET_NAMES[target], canonical: canonical, confidence: confidence, reason: reason });
	}

	var CANONICAL_PREFIXES = [
		'spellcheck:', 'spell check:', 'fix grammar:', 'grammar fix:', 'lint:',
		'format code:', 'typecheck:', 'test output:', 'check citations:',
		'template ', 'macro ', 'define ', 'events on ', 'search:', 'find in docs:',
		'find in code:', 'validate json ', 'is valid json:', 'anomalies:',
		'anomaly:', 'outliers:', 'forecast:', 'recommend:', 'language:',
		'language id:', 'langid:', 'topics', 'kmeans', 'k-means', 'pca:',
		'pagerank:', 'page rank:', 'shortest path ', 'ppm:', 'evolve:',
		'genetic programming:', 'fit expression:', 'fsm ', 'fsm:', 'regex ',
		'program:', 'sat:', 'smt:', 'tictactoe:', 'expert:', 'workflow:',
		'sql ', 'chord ', 'scale ', 'interval ', 'transpose ', 'balance:',
		'molar mass', 'edges:', 'sobel:', 'edge detect:', 'template match:',
		'template-match:', 'fingerprint:', 'fingerprint match:', 'audio match:',
		'audio fingerprint:', 'clean csv:', 'clean data:', 'clean:', 'chart ',
		'bar chart:', 'line chart:', 'projectile:', 'pendulum:', 'free fall:',
		'freefall:', 'orbit:', 'summarize:', 'summarise:', 'tldr:', 'paraphrase:',
		'reword:', 'context:', 'continue:', 'continue ', 'path ', 'plan ',
		'can we conclude ', 'is it true that ',
	];
	function declineReason(q) {
		var t = String(q == null ? '' : q).trim();
		if (!t || t.length > 8192) return 'empty-or-oversized';
		var low = lower(t);
		if (CANONICAL_PREFIXES.some(function (p) { return low.indexOf(p) === 0; })) return 'already-canonical';
		if (low.indexOf('extract ') === 0 && low.indexOf('extract all ') !== 0 && low.indexOf(' from') >= 0) return 'already-canonical';
		if (low.indexOf('search ') === 0 && !['search for ', 'search my ', 'search the ',
			'search online', 'search documents', 'search docs'].some(function (p) { return low.indexOf(p) === 0; })) return 'already-canonical';
		if (low.indexOf('classify ') === 0 && low.indexOf('classify this') !== 0 &&
			low.indexOf('classify the following') !== 0) return 'already-canonical';
		if (low.indexOf('contact ') === 0 && low.indexOf('contact info') !== 0) return 'already-canonical';
		var neg = ["don't ", 'do not ', 'never ', 'no need to ', 'if i asked', 'if i ask',
			'suppose ', 'imagine ', 'what if i ', 'hypothetically'];
		if (neg.some(function (p) { return low.indexOf(p) === 0; })) return 'negated-or-hypothetical';
		var meta = ['explain ', 'describe ', 'discuss ', 'tell me about ', 'write an essay',
			'write a poem', 'write a story', 'write an article', 'write about', 'essay about',
			'what does ', 'how does ', 'how do ', 'why does ', 'why do ',
			'what is the meaning of', 'meaning of the word ', 'history of ', 'who invented', 'compare '];
		for (var i = 0; i < meta.length; i++) {
			if (low.indexOf(meta[i]) === 0) {
				var computable = ['how many ', 'how much is ', 'how do i deploy', 'how do i backup',
					'how do i migrate', 'how do i release', 'how do i reach', 'how can i reach']
					.some(function (p) { return low.indexOf(p) === 0; });
				if (!computable) return 'discussion-not-request';
			}
		}
		if (low.indexOf(' mean?') >= 0 || low.indexOf(' means?') >= 0) return 'discussion-not-request';
		var chain = (low.indexOf('search') >= 0 || low.indexOf('look up') >= 0) &&
			(low.indexOf('summarize') >= 0 || low.indexOf('summarise') >= 0);
		if (!chain && [' and then ', ' and also ', '; then'].some(function (p) { return low.indexOf(p) >= 0; })) return 'multi-task';
		return null;
	}

	function routeCandidates(q) {
		var out = [];
		if (declineReason(q) !== null) return out;
		var s = unwrapWrappers(q);
		var low = lower(s);
		/* payload_after rule: patterns -> canonical(payload), with
		 * optional guard(payload) exactly as the Rust block. */
		function rule(intent, target, conf, reason, pats, canon, guard) {
			var p = payloadAfter(s, pats);
			if (p !== null && (!guard || guard(p))) pushRoute(out, intent, target, canon(p), conf, reason);
			return p;
		}
		function pre(prefix) { return function (p) { return prefix + p; }; }

		/* ----- round-1 payload mechanisms ----- */
		rule('spell', 'Pseudo', 0.95, 'spelling imperative + payload',
			['check the spelling of ', 'check spelling of ', 'check the spelling in ',
			 'check spelling in ', 'correct the spelling of ', 'correct spelling of ',
			 'fix the spelling of ', 'fix spelling of ', 'fix typos in ', 'fix the typos in ',
			 'spellcheck this: ', 'spellcheck this ', 'spell check this: ', 'spell check this '],
			pre('spellcheck: '));
		/* Compound spelling+grammar: both at equal confidence so the
		 * margin rule declines instead of silently picking one. */
		var compound = payloadAfter(s, ['fix the spelling and grammar of ', 'fix spelling and grammar of ',
			'fix the grammar and spelling of ', 'fix grammar and spelling of ']);
		if (compound !== null) {
			pushRoute(out, 'spell', 'Pseudo', 'spellcheck: ' + compound, 0.94, 'compound spelling+grammar request');
			pushRoute(out, 'grammar', 'Pseudo', 'fix grammar: ' + compound, 0.94, 'compound spelling+grammar request');
		}
		rule('grammar', 'Pseudo', 0.94, 'grammar imperative + payload',
			['fix the grammar of ', 'fix grammar of ', 'fix the grammar in ', 'correct the grammar of ',
			 'correct grammar of ', 'grammar check ', 'check the grammar of ', 'proofread '],
			pre('fix grammar: '));
		rule('lint', 'Pseudo', 0.94, 'lint imperative + code payload',
			['lint this code: ', 'lint this code ', 'lint the code: ',
			 'check this code for lint issues: ', 'check this code for problems: ',
			 'check this code for errors: '], pre('lint: '));
		rule('format-code', 'Pseudo', 0.94, 'format imperative + code payload',
			['format this code: ', 'format this code ', 'pretty print this code: ',
			 'pretty-print this code: ', 'reindent this code: ', 'indent this code: '],
			pre('format code: '));
		rule('typecheck', 'Pseudo', 0.94, 'typecheck imperative + code payload',
			['typecheck this code: ', 'type check this code: ', 'type-check this code: ',
			 'check the types in ', 'check types in '], pre('typecheck: '));
		rule('test-output', 'Pseudo', 0.94, 'test-output imperative + passed/failed payload',
			['parse this test output: ', 'parse the test output: ', 'what do these test results mean: ',
			 'summarize this test output: ', 'read this test output: '], pre('test output: '),
			function (p) { return lower(p).indexOf(' passed') >= 0; });
		rule('citations', 'Pseudo', 0.94, 'citation imperative + payload',
			['check the citations in ', 'check citations in ', 'verify the citations in ',
			 'verify citations in ', 'check the references in ', 'verify the references in '],
			pre('check citations: '));
		/* Extraction: verb + kind + from/in + payload. */
		[['emails', ['email addresses', 'emails', 'email']],
		 ['urls', ['urls', 'links', 'web addresses']],
		 ['ips', ['ip addresses', 'ips']],
		 ['hex', ['hex colors', 'hex colours', 'color codes']],
		 ['dates', ['dates']], ['numbers', ['numbers']],
		 ['hashtags', ['hashtags']], ['mentions', ['mentions']]].forEach(function (pair) {
			var kind = pair[0];
			pair[1].forEach(function (name) {
				['extract all ', 'extract ', 'pull out all ', 'pull out ', 'find all ', 'find ',
				 'list all ', 'list ', 'get all ', 'get '].forEach(function (verb) {
					[' from: ', ' from ', ' in: ', ' in '].forEach(function (prep) {
						rule('extract', 'Pseudo', 0.94, 'extract verb + kind + payload',
							[verb + name + prep], pre('extract ' + kind + ' from: '));
					});
				});
				rule('extract', 'Pseudo', 0.92, 'extract question + kind + payload',
					['what ' + name + ' are in '], pre('extract ' + kind + ' from: '));
			});
		});
		/* Templates / macros: named, with k=v slots (expansion only). */
		[['template', 'template'], ['macro', 'macro']].forEach(function (pair) {
			['fill in the ', 'fill out the ', 'fill the ', 'use the ', 'expand the ', 'apply the ']
				.forEach(function (lead) {
					var rest = stripCi(s, lead);
					if (rest === null) return;
					var sp = rest.indexOf(' ');
					var name = sp < 0 ? rest : rest.slice(0, sp);
					var tail = sp < 0 ? '' : rest.slice(sp + 1);
					var args = stripCi(tail, pair[1] + ' with ') || stripCi(tail, pair[1] + ': ') ||
						stripCi(tail, pair[1]);
					if (args === null) return;
					var kvs = kvPairs(cleanPayload(args));
					if (name && kvs.length) pushRoute(out, pair[0], 'Pseudo',
						pair[1] + ' ' + name + ' ' + kvs.join(' '), 0.93, 'named template/macro + k=v slots');
				});
		});
		var greet = afterAny(s, ['greet ']);
		if (greet !== null) {
			var g = trimEndChars(greet.trim(), '.?');
			var at = g.indexOf(' at ');
			if (at > 0) {
				var gn = g.slice(0, at).trim(), gp = g.slice(at + 4).trim();
				if (gn && gp && wordCount(gn) === 1 && wordCount(gp) === 1)
					pushRoute(out, 'template', 'Pseudo',
						'template greeting name=' + gn + ' place=' + gp, 0.88,
						'greet name at place -> greeting template');
			}
		}
		rule('search-local', 'Pseudo', 0.94, 'local-scope search imperative',
			['search my documents for ', 'search my docs for ', 'search my notes for ',
			 'search my codebase for ', 'search my files for ', 'search the documents for ',
			 'search the docs for ', 'search documents for ', 'search docs for ',
			 'find in my documents ', 'find in my docs ', 'find in my notes ',
			 'look in my documents for ', 'look in my docs for '],
			function (p) { return 'search: ' + trimEndChars(p, '?'); });
		/* Dictionary / knowledge graph / calendar / contacts / rules. */
		var dictP = payloadAfter(s, ['definition of the word ', 'definition of ',
			"what's the meaning of the word ", 'define the word ']);
		if (dictP !== null) {
			var dw = trimEndChars(dictP.split(/\s+/)[0] || '', '?.');
			if (dw) pushRoute(out, 'dictionary', 'Pseudo', 'define ' + dw, 0.93, 'definition question + word');
		}
		var capP = payloadAfter(s, ['what is the capital city of ', 'capital city of ',
			"what's the capital of ", 'capital of ']);
		if (capP !== null) {
			var place = trimEndChars(capP, '?.').trim();
			if (place && wordCount(place) <= 3) pushRoute(out, 'knowledge-graph', 'Pseudo',
				'what is the capital of ' + lower(place), 0.92, 'capital-of question');
		}
		var presP = payloadAfter(s, ['who is president of ', 'who is the president of ']);
		if (presP !== null) {
			var pp = trimEndChars(presP, '?.').trim();
			if (pp) pushRoute(out, 'knowledge-graph', 'Pseudo',
				'who is the president of ' + lower(pp), 0.92, 'president-of question');
		}
		if ((low.indexOf('calendar') >= 0 || low.indexOf('events') >= 0 ||
			low.indexOf('scheduled') >= 0 || low.indexOf("what's on") >= 0 ||
			low.indexOf('what is on') >= 0) && low.indexOf('schedule a') < 0) {
			var cdate = findDate(s);
			if (cdate) pushRoute(out, 'calendar', 'Pseudo', 'events on ' + cdate, 0.92,
				'calendar/events question + ISO date');
		}
		var reachP = payloadAfter(s, ['how can i reach ', 'how do i reach ', 'contact info for ',
			'contact information for ', 'how to reach ']);
		if (reachP !== null) {
			var rn = trimEndChars(reachP, '?.').trim();
			if (rn && wordCount(rn) <= 2) pushRoute(out, 'contacts', 'Pseudo',
				'contact ' + lower(rn), 0.92, 'reach/contact question + name');
		}
		["'s email", "'s phone", "'s contact"].some(function (suf) {
			var i = low.indexOf(suf);
			if (i < 0) return false;
			var nm = low.slice(0, i).split(/\s+/).pop() || '';
			if (nm) pushRoute(out, 'contacts', 'Pseudo', 'contact ' + nm, 0.90,
				'possessive email/phone question');
			return true;
		});
		rule('rule-engine', 'Pseudo', 0.90, 'deduce/follow question + fact',
			['does it follow that ', 'can you deduce ', 'can we deduce ', 'does that imply ',
			 'is it derivable that '],
			function (p) { return 'can we conclude ' + trimEndChars(p, '?.').trim(); });
		/* Classify: k=v, "x is y and ...", or category-of payload. */
		var classP = payloadAfter(s, ['classify this: ', 'classify this ', 'classify the following: ',
			'what category is this: ', 'what category is this ', 'is this code or prose: ',
			'is this code or prose ']);
		if (classP !== null) {
			var kvs2 = kvPairs(classP);
			if (kvs2.length >= 2) {
				pushRoute(out, 'classify', 'Pseudo', 'classify ' + kvs2.join(' '), 0.94,
					'classify imperative + k=v features');
			} else {
				var feats = [];
				classP.split(' and ').forEach(function (part) {
					part = trimEndChars(part.trim(), '.?');
					var i = part.indexOf(' is ');
					if (i > 0) {
						var k = part.slice(0, i).trim(), v = part.slice(i + 4).trim();
						if (wordCount(k) === 1 && wordCount(v) === 1) feats.push(k + '=' + v);
					}
				});
				if (feats.length >= 2) pushRoute(out, 'classify', 'Pseudo',
					'classify ' + feats.join(' '), 0.92, "classify imperative + 'x is y' features");
				else if (wordCount(classP) >= 3) pushRoute(out, 'classify', 'Pseudo',
					'classify ' + classP, 0.88, 'category question + payload (compression)');
			}
		}
		rule('json-validate', 'Pseudo', 0.94, 'json-validity question + JSON payload',
			['is this valid json: ', 'is this valid json ', 'validate this json: ',
			 'validate this json ', 'check if this json is valid: ', 'check this json: '],
			pre('is valid json: '),
			function (p) { return p[0] === '{' || p[0] === '['; });
		if (low.indexOf('against') >= 0 && low.indexOf('schema') >= 0 && low.indexOf('{') >= 0) {
			var jrest = afterAny(s, ['check if ', 'validate ', 'check ', 'does ']);
			if (jrest !== null) {
				var rlow = lower(jrest);
				[' against schema ', ' against the schema ', ' match schema ',
				 ' match the schema ', ' satisfy schema ', ' conform to schema '].forEach(function (sep) {
					var pos = rlow.indexOf(sep);
					if (pos < 0) return;
					var value = jrest.slice(0, pos).trim()
						.replace(/^this json /, '').replace(/^json /, '');
					var schema = trimEndChars(jrest.slice(pos + sep.length).trim(), '?');
					if (value[0] === '{' && schema[0] === '{') pushRoute(out, 'json-validate',
						'Pseudo', 'validate json ' + value + ' against schema ' + schema, 0.94,
						'value + schema JSON payloads');
				});
			}
		}
		/* ----- symbolic math / units / dates ----- */
		mathCandidates(s, low, out);
		unitCandidates(s, low, out);
		var date = findDate(s);
		if (date) {
			if (low.indexOf('day of the week') >= 0 || low.indexOf('weekday') >= 0 ||
				low.indexOf('what day does') >= 0 || low.indexOf('what day is') >= 0)
				pushRoute(out, 'dates', 'Pseudo', 'what day of week is ' + date, 0.93,
					'weekday question + ISO date');
			var dates = s.split(/[\s,?]+/).filter(isDateToken);
			if (dates.length === 2 && low.indexOf('days between') >= 0)
				pushRoute(out, 'dates', 'Pseudo', 'days between ' + dates[0] + ' and ' + dates[1],
					0.94, 'days-between question + two ISO dates');
			['after', 'before'].forEach(function (word) {
				var pos = low.indexOf(' days ' + word + ' ');
				if (pos < 0) return;
				var n = low.slice(0, pos).split(/\s+/).pop();
				if (/^-?\d+$/.test(n)) pushRoute(out, 'dates', 'Pseudo',
					n + ' days ' + word + ' ' + date, 0.93, 'date-shift question + ISO date');
			});
		}
		/* Planner: grid path + HTN steps. */
		if (low.indexOf('grid') >= 0 && (low.indexOf('path') >= 0 || low.indexOf('route') >= 0)) {
			var dims = s.split(/\s+/).filter(function (t) {
				var p = t.split('x');
				return p.length === 2 && p.every(function (x) { return /^\d+$/.test(x); });
			})[0];
			var coords = s.split(/[\s?]+/).map(function (t) { return t.replace(/,+$/, ''); })
				.filter(function (t) {
					var p = t.split(',');
					return p.length === 2 && p.every(function (x) { return /^\d+$/.test(x); });
				});
			if (dims && coords.length >= 2) pushRoute(out, 'planner', 'Pseudo',
				'path ' + dims + ' start ' + coords[0] + ' goal ' + coords[1] +
				(coords.length > 2 ? ' walls ' + coords.slice(2).join(' ') : ''), 0.92,
				'grid path request + dims/coords');
		}
		['deploy', 'backup', 'migrate', 'release'].forEach(function (kw) {
			if (low === 'steps to ' + kw || low.indexOf('steps to ' + kw + ' ') === 0 ||
				low.indexOf('how do i ' + kw) === 0 || low.indexOf('plan to ' + kw) === 0 ||
				low.indexOf('checklist to ' + kw) === 0 || low.indexOf('checklist for ' + kw) === 0)
				pushRoute(out, 'planner', 'Pseudo', 'plan ' + kw, 0.90, 'HTN plan request');
		});

		/* ----- round-2 ML ----- */
		rule('anomalies', 'PseudoMore', 0.94, 'outlier imperative + number list',
			['find outliers in ', 'find the outliers in ', 'which numbers are outliers in ',
			 'detect anomalies in ', 'find anomalies in ', 'any outliers in '],
			pre('anomalies: '), function (p) { return numList(p) !== null; });
		if (low.indexOf('forecast') >= 0 || low.indexOf('predict the next') >= 0) {
			var toks = low.split(/\s+/), horizon = 1;
			for (var ti = 0; ti + 1 < toks.length; ti++)
				if (toks[ti] === 'next' && /^\d+$/.test(toks[ti + 1])) { horizon = +toks[ti + 1]; break; }
			[' from ', ' in ', ': '].some(function (sep) {
				var pos = low.lastIndexOf(sep);
				if (pos < 0) return false;
				var p = cleanPayload(s.slice(pos + sep.length));
				if (numList(p) !== null) {
					pushRoute(out, 'forecast', 'PseudoMore',
						'forecast: ' + p + ' next ' + horizon, 0.92,
						'forecast imperative + number series');
					return true;
				}
				return false;
			});
		}
		var recP = payloadAfter(s, ['recommend something for ', 'what should i recommend for ']);
		if (recP !== null && lower(recP).indexOf('ratings') >= 0 && recP.indexOf('=') >= 0) {
			var gi = recP.indexOf(' given ');
			if (gi > 0) pushRoute(out, 'recommend', 'PseudoMore',
				'recommend: ' + cleanPayload(recP.slice(gi + 7)) + ' for ' + recP.slice(0, gi).trim(),
				0.90, 'recommend request + ratings payload');
		}
		rule('language', 'PseudoMore', 0.93, 'language-id question + text payload',
			['what language is this: ', 'what language is this ', 'identify the language of ',
			 'which language is this: ', 'which language is this '], pre('language: '),
			function (p) { return wordCount(p) >= 3; });
		if (low.indexOf('topics') >= 0 && s.indexOf('|') >= 0) {
			var colon = s.indexOf(':');
			if (colon >= 0 && low.slice(0, colon).indexOf('topic') >= 0) {
				var kTok = low.slice(0, colon).split(/\s+/).filter(function (t) { return /^\d+$/.test(t); })[0];
				pushRoute(out, 'topics', 'PseudoMore',
					'topics ' + (kTok || 2) + ': ' + s.slice(colon + 1).trim(), 0.92,
					'topic request + pipe-separated docs');
			}
		}
		if ((low.indexOf('cluster') >= 0 || low.indexOf('k-means') >= 0 || low.indexOf('kmeans') >= 0) &&
			s.indexOf(':') >= 0) {
			var lc = s.lastIndexOf(':');
			var kk = low.slice(0, lc).split(/\s+/).filter(function (t) { return /^\d+$/.test(t); })[0];
			var kpayload = s.slice(lc + 1).trim();
			if (kk && kpayload.indexOf(',') >= 0) pushRoute(out, 'kmeans', 'PseudoMore',
				'kmeans ' + kk + ': ' + kpayload, 0.92, 'cluster request + k + points');
		}
		rule('pca', 'PseudoMore', 0.93, 'pca imperative + points',
			['run pca on ', 'pca of ', 'principal components of ', 'principal component analysis of '],
			pre('pca: '), function (p) { return p.indexOf(',') >= 0; });
		rule('pagerank', 'PseudoMore', 0.93, 'pagerank imperative + edges',
			['pagerank of ', 'page rank of ', 'rank these pages: ', 'rank these links: ',
			 'rank the pages in '], pre('pagerank: '),
			function (p) { return p.indexOf('->') >= 0; });
		if ((low.indexOf('shortest') >= 0 || low.indexOf('quickest route') >= 0) && s.indexOf('->') >= 0) {
			var ltoks = low.split(/\s+/), from = null, to = null;
			for (var wi = 0; wi + 1 < ltoks.length; wi++) {
				if (ltoks[wi] === 'from' && from === null) from = ltoks[wi + 1];
				if (ltoks[wi] === 'to' && to === null) to = ltoks[wi + 1];
			}
			var edges = s.split(/\s+/).filter(function (t) { return t.indexOf('->') >= 0; });
			if (from && to && edges.length) pushRoute(out, 'shortest-path', 'PseudoMore',
				'shortest path ' + from + ' to ' + to + ': ' + edges.join(' '), 0.92,
				'shortest-route question + edges');
		}
		var ppmP = payloadAfter(s, ['predict the next character after ',
			'predict the next character in ', 'next character after ']);
		if (ppmP !== null) {
			var pp2 = trimEndChars(ppmP, '?.').trim();
			if (pp2.length >= 4 && pp2.indexOf(' ') < 0) pushRoute(out, 'ppm', 'PseudoMore',
				'ppm: ' + pp2, 0.92, 'next-character question + sequence');
		}
		/* ----- round-2 symbolic ----- */
		rule('program-synthesis', 'PseudoMore', 0.93, 'formula-fit request + input->output pairs',
			['find a formula fitting ', 'find a formula for ', 'find an expression fitting ',
			 'what function fits ', 'fit a formula to '], pre('program: '),
			function (p) { return p.indexOf('->') >= 0; });
		if (low.indexOf('regex') >= 0 || low.indexOf('regular expression') >= 0) {
			['matching ', 'that matches ', 'for '].some(function (sep) {
				var pos = low.indexOf(sep);
				if (pos < 0) return false;
				var rest = s.slice(pos + sep.length), rlow2 = lower(rest);
				var bi = rlow2.indexOf(' but not ');
				var posPart = trimEndChars((bi >= 0 ? rest.slice(0, bi) : rest).trim(), '.?');
				var negPart = bi >= 0 ? rest.slice(bi + 9).trim() : null;
				if (posPart && wordCount(posPart) <= 8) pushRoute(out, 'regex-synthesis',
					'PseudoMore', 'regex from: ' + posPart +
					(negPart ? ' not: ' + trimEndChars(negPart, '.?') : ''), 0.92,
					'regex request + positive/negative examples');
				return true;
			});
		}
		var satP = payloadAfter(s, ['is this satisfiable: ', 'check satisfiability of ',
			'solve this sat problem: ']);
		if (satP !== null) {
			pushRoute(out, 'sat', 'PseudoMore', 'sat: ' + satP, 0.93,
				'satisfiability question + formula');
		} else if ((low.indexOf('is ') === 0 && /satisfiable$/.test(low)) || /satisfiable\?$/.test(low)) {
			var sp2 = trimEndChars(s.slice(3).trim(), '?').trim().replace(/satisfiable$/, '').trim();
			if (sp2.indexOf(' or ') >= 0 || sp2.indexOf(' and ') >= 0)
				pushRoute(out, 'sat', 'PseudoMore', 'sat: ' + sp2, 0.92, 'is <formula> satisfiable');
		}
		if ((low.indexOf('<=') >= 0 || low.indexOf('>=') >= 0) &&
			(low.indexOf('find ') >= 0 || low.indexOf('solve ') >= 0 || low.indexOf('constraints') >= 0)) {
			var sc = s.indexOf(':');
			if (sc >= 0) {
				var smtP = s.slice(sc + 1).trim();
				if (smtP.indexOf('<=') >= 0 || smtP.indexOf('>=') >= 0)
					pushRoute(out, 'smt', 'PseudoMore', 'smt: ' + smtP, 0.92,
						'difference constraints payload');
			}
		}
		if (low.indexOf('tic-tac-toe') >= 0 || low.indexOf('tic tac toe') >= 0 ||
			low.indexOf('tictactoe') >= 0) {
			var board = s.split(/\s+/).filter(function (t) {
				var b = trimEndChars(t, '?,');
				return b.length === 9 && /^[XOxo.]+$/.test(b);
			})[0];
			if (board) pushRoute(out, 'tictactoe', 'PseudoMore',
				'tictactoe: ' + trimEndChars(board, '?,').toUpperCase(), 0.94,
				'tic-tac-toe question + 9-cell board');
		}
		/* Expert system: symptom report; medical wording never routes. */
		var medical = ['fever', 'headache', 'pain', 'doctor', 'diagnose', 'symptom', 'cough',
			'rash', 'dizzy'].some(function (w) { return low.indexOf(w) >= 0; });
		if (!medical && ["won't turn on", 'wont turn on', 'no lights', 'dripping faucet',
			'toilet keeps running', 'smell gas', 'overheating']
			.some(function (w) { return low.indexOf(w) >= 0; }) &&
			(low.indexOf('what') >= 0 || low.indexOf('help') >= 0 || low.indexOf('why') >= 0 ||
			 low.indexOf('my ') === 0))
			pushRoute(out, 'expert-system', 'PseudoMore', 'expert: ' + trimEndChars(s, '?'), 0.88,
				'symptom report + help framing');
		if (low.indexOf('if ') === 0 && low.indexOf(' then ') >= 0) {
			var wf = trimEndChars(s, '?').trim();
			[', what fires', ' what fires', ', which actions fire'].forEach(function (tail) {
				if (lower(wf).slice(-tail.length) === tail) wf = wf.slice(0, -tail.length);
			});
			wf = wf.split(' is ').join('=');
			if (wf.indexOf(';') >= 0) pushRoute(out, 'workflow', 'PseudoMore', 'workflow: ' + wf,
				0.92, 'if-then rule + fact payload');
		}
		if (low.indexOf('sql') >= 0 && s.indexOf('(') >= 0 && s.indexOf(':') >= 0) {
			var sqlc = s.indexOf(':'), head = s.slice(0, sqlc), lp = head.indexOf('(');
			if (lp >= 0) {
				var table = head.slice(0, lp).split(/\s+/).pop() || '';
				if (table) pushRoute(out, 'sql', 'PseudoMore',
					'sql ' + table + head.slice(lp) + ': ' + s.slice(sqlc + 1).trim(), 0.93,
					'sql request + schema + query');
			}
		}
		/* Music / chemistry. */
		var notesP = payloadAfter(s, ['what notes are in the ', 'what notes are in ',
			'notes in the ', 'notes in ']);
		if (notesP !== null) {
			var np = trimEndChars(notesP, '?.').trim();
			if (/ chord$/.test(np)) pushRoute(out, 'music', 'PseudoMore',
				'chord ' + np.slice(0, -6).trim(), 0.93, 'notes-in-chord question');
			else if (/ scale$/.test(np)) pushRoute(out, 'music', 'PseudoMore',
				'scale ' + np.slice(0, -6).trim(), 0.93, 'notes-in-scale question');
		}
		var intP = payloadAfter(s, ['what is the interval from ', 'interval from ', 'interval between ']);
		if (intP !== null) {
			var ip = trimEndChars(intP, '?.').trim().split(' and ').join(' to ');
			if (ip.indexOf(' to ') >= 0) pushRoute(out, 'music', 'PseudoMore', 'interval ' + ip,
				0.92, 'interval question');
		}
		rule('music', 'PseudoMore', 0.92, 'transpose imperative + notes', ['transpose '],
			function (p) { return 'transpose ' + trimEndChars(p, '?.'); },
			function (p) { var l = lower(p); return l.indexOf(' up ') >= 0 || l.indexOf(' down ') >= 0; });
		rule('chemistry', 'PseudoMore', 0.94, 'balance imperative + equation',
			['balance this equation: ', 'balance the equation ', 'balance equation '],
			pre('balance: '),
			function (p) { return p.indexOf('->') >= 0 || p.indexOf('=') >= 0; });
		var molP = payloadAfter(s, ['what is the molar mass of ', 'molar mass of ']);
		if (molP !== null) {
			var formula = trimEndChars(molP.split(/\s+/)[0] || '', '?.');
			if (/\d/.test(formula) || formula.length <= 3) pushRoute(out, 'chemistry',
				'PseudoMore', 'molar mass ' + formula, 0.94, 'molar-mass question + formula');
		}
		/* ----- round-2 media / data / physics ----- */
		rule('edges', 'PseudoMore', 0.93, 'edge imperative + matrix payload',
			['detect edges in ', 'find edges in ', 'edge detection on ', 'sobel edges of '],
			pre('edges: '),
			function (p) { return p.indexOf(';') >= 0 && /\d/.test(p); });
		if (low.indexOf('template') >= 0 && low.indexOf('match') >= 0 && s.indexOf(';') >= 0) {
			var tmc = s.indexOf(':');
			if (tmc >= 0) pushRoute(out, 'template-match', 'PseudoMore',
				'template match: ' + s.slice(tmc + 1).trim(), 0.92,
				'template-match request + matrices');
		}
		rule('fingerprint', 'PseudoMore', 0.93, 'fingerprint imperative + samples',
			['fingerprint this audio signal: ', 'fingerprint this signal: ', 'audio fingerprint of '],
			pre('fingerprint: '), function (p) { return numList(p) !== null; });
		rule('clean-csv', 'PseudoMore', 0.93, 'clean imperative + csv payload',
			['clean up this csv: ', 'clean this csv: ', 'clean up this data: ',
			 'dedupe this csv: ', 'fix this csv: '], pre('clean csv: '),
			function (p) { return p.indexOf(',') >= 0; });
		[['bar', ['make a bar chart of ', 'draw a bar chart of ', 'bar chart of ', 'chart these values: ']],
		 ['line', ['make a line chart of ', 'draw a line chart of ', 'line chart of ', 'sparkline of ']],
		 ['svg bar', ['make an svg bar chart of ', 'svg bar chart of ']]].forEach(function (pair) {
			rule('chart', 'PseudoMore', 0.93, 'chart imperative + data payload', pair[1],
				pre('chart ' + pair[0] + ': '),
				function (p) { return p.indexOf('=') >= 0 || numList(p) !== null; });
		});
		physicsCandidates(s, low, out);

		/* ----- dialogue ----- */
		rule('summarize', 'Dialogue', 0.94, 'summary imperative + passage payload',
			['summarize this text: ', 'summarize this passage: ', 'summarize the following text: ',
			 'summarise this text: ', 'give me a summary of this text: ', 'give me a summary of: ',
			 'summary of this text: ', 'tldr this passage: ', 'tldr this text: ', 'shorten this text: '],
			pre('summarize: '), function (p) { return wordCount(p) >= 8; });
		rule('paraphrase', 'Dialogue', 0.93, 'paraphrase imperative + sentence payload',
			['paraphrase this sentence: ', 'paraphrase this: ', 'reword this sentence: ',
			 'reword this: ', 'say this differently: ', 'rewrite this sentence: '],
			pre('paraphrase: '), function (p) { return wordCount(p) >= 3; });
		rule('form', 'Dialogue', 0.92, 'reminder request -> dialogue form',
			['set a reminder to ', 'create a reminder to ', 'add a reminder to '],
			pre('remind me to '));
		rule('form', 'Dialogue', 0.90, 'meeting request -> dialogue form',
			['arrange a meeting ', 'set up a meeting '], pre('schedule a meeting '));
		var supportRequest = ['support with ', 'support for ', 'support me with ', 'support case ',
			'support:', 'i need support ', 'contact support ', 'open a support case ']
			.some(function (p) { return low.indexOf(p) === 0; });
		if (supportRequest && ['order', 'refund', 'billing', 'login', 'damaged']
			.some(function (w) { return low.indexOf(w) >= 0; }))
			pushRoute(out, 'fsm-dialogue', 'PseudoMore', 'fsm support: ' + trimEndChars(s, '?'),
				0.86, 'support request + issue keywords');
		var onb = afterAny(s, ['start onboarding', 'begin onboarding', 'onboard me']);
		if (onb !== null) {
			var op = onb.replace(/^[,:\s]+/, '');
			pushRoute(out, 'fsm-dialogue', 'PseudoMore',
				op ? 'fsm onboarding: ' + cleanPayload(op) : 'fsm onboarding', 0.90, 'onboarding request');
		}
		/* ----- tools (plan only; execution stays sandbox/MCP-owned) ----- */
		var webP = payloadAfter(s, ['search the web for ', 'search online for ',
			'search the internet for ', 'look up online ', 'find online ', 'google ']);
		if (webP !== null) {
			pushRoute(out, 'web-search', 'Tool', 'search for ' + trimEndChars(webP, '?'), 0.93,
				'web-scope search imperative');
		} else {
			var bareP = payloadAfter(s, ['search for ', 'look up ', 'lookup ']);
			if (bareP !== null) pushRoute(out, 'web-search', 'Tool',
				'search for ' + trimEndChars(bareP, '?'), 0.86,
				'bare search imperative (web by tool-router semantics)');
		}
		var newsP = payloadAfter(s, ['latest news about ', 'news about ', 'latest on ']);
		if (newsP !== null) {
			var topic = trimEndChars(newsP, '?').trim();
			if (topic) pushRoute(out, 'web-search', 'Tool',
				'search for latest news about ' + topic, 0.90,
				'latest-news request + topic -> web search plan');
		}
		var weatherP = payloadAfter(s, ["what's the weather like in ", 'what is the weather like in ',
			"what's the weather in ", 'what is the weather in ', "how's the weather in ",
			'how is the weather in ', 'check the weather in ', 'check weather in ', 'weather in ',
			'will it rain in ', 'is it raining in ', 'is it going to rain in ']);
		if (weatherP !== null) {
			var wplace = trimEndChars(weatherP, '?.').trim();
			if (wplace && wordCount(wplace) <= 3) pushRoute(out, 'weather', 'Tool',
				'weather in ' + wplace, 0.92, 'weather question/request + place');
		}
		var fetchP = payloadAfter(s, ['fetch ', 'open the url ', 'download the page ', 'get the page ']);
		if (fetchP !== null) {
			var url = fetchP.split(/\s+/)[0] || '';
			if (/^https?:\/\//.test(url)) pushRoute(out, 'fetch-url', 'Tool', 'fetch ' + url, 0.94,
				'fetch imperative + URL');
		}
		var readP = payloadAfter(s, ['read the file ', 'read file ', 'show me the file ',
			'show the contents of ', 'open the file ']);
		if (readP !== null) {
			var path = trimEndChars(readP.split(/\s+/)[0] || '', '?.');
			if (path.indexOf('/') >= 0 || path.indexOf('.') >= 0) pushRoute(out, 'read-file',
				'Tool', 'read file ' + path, 0.92, 'read-file imperative + path');
		}
		if ((low.indexOf('send an email') === 0 || low.indexOf('send email') === 0 ||
			low.indexOf('email ') === 0) && s.indexOf('@') >= 0)
			pushRoute(out, 'send-email', 'Tool', s, 0.88,
				'send-email imperative + address (plan only)');
		return out;
	}

	function fmtNumRoute(v) {
		return v % 1 === 0 && Math.abs(v) < 1e15 ? String(Math.trunc(v)) : String(v);
	}
	/* Translate word operators; null unless a clean arithmetic
	 * expression containing an operator/function results. */
	function wordMath(p) {
		var e = ' ' + trimEndChars(String(p).trim(), '?.') + ' ';
		var pos = e.indexOf(' square root of ');
		if (pos >= 0) {
			var rest = e.slice(pos + 16);
			var num = (rest.match(/^[\d.]*/) || [''])[0];
			if (!num) return null;
			e = e.slice(0, pos) + ' sqrt(' + num + ') ' + rest.slice(num.length);
		}
		[[' multiplied by ', ' * '], [' divided by ', ' / '], [' times ', ' * '],
		 [' plus ', ' + '], [' minus ', ' - '], [' squared', '^2'], [' cubed', '^3'],
		 [' to the power of ', '^']].forEach(function (pair) {
			e = e.split(pair[0]).join(pair[1]);
		});
		e = e.trim();
		var hasOp = /[+\-*/^%!]/.test(e) || e.indexOf('(') >= 0;
		var clean = /^[0-9\s+\-*/^%().,sqrtabslnlogincostanfloorceilroundexpminmaxpitaue]*$/.test(e);
		return hasOp && clean && /\d/.test(e) ? e : null;
	}
	function mathCandidates(s, low, out) {
		[[['greatest common divisor of ', 'greatest common factor of ', 'gcd of '], 'gcd'],
		 [['least common multiple of ', 'lcm of '], 'lcm']].forEach(function (pair) {
			var p = payloadAfter(s, pair[0]);
			if (p === null) return;
			var nums = p.split(/[\s,?]+/).filter(function (t) { return /^-?\d+$/.test(t); });
			if (nums.length >= 2) pushRoute(out, 'math', 'Pseudo',
				pair[1] + ' ' + nums.join(' '), 0.94, 'gcd/lcm question + integers');
		});
		if (low.indexOf('is ') === 0 && low.indexOf('prime') >= 0) {
			var n = low.split(/\s+/).filter(function (t) { return /^-?\d+$/.test(t); })[0];
			if (n !== undefined) pushRoute(out, 'math', 'Pseudo', 'is ' + n + ' prime', 0.94,
				'primality question + integer');
		}
		var fracP = payloadAfter(s, ['simplify the fraction ', 'reduce the fraction ', 'simplify fraction ']);
		if (fracP !== null) {
			var fp = trimEndChars(fracP, '?.').trim();
			if (fp.indexOf('/') >= 0) pushRoute(out, 'math', 'Pseudo', 'simplify ' + fp, 0.94,
				'fraction-simplify imperative');
		}
		var solveP = payloadAfter(s, ['solve for x: ', 'solve for x when ', 'solve for x ',
			'find x if ', 'find x when ']);
		if (solveP !== null && solveP.indexOf('=') >= 0) pushRoute(out, 'math', 'Pseudo',
			'solve ' + trimEndChars(solveP, '?.'), 0.94, 'solve-for-x request + equation');
		var derivP = payloadAfter(s, ['differentiate ', 'take the derivative of ',
			'what is the derivative of ']);
		if (derivP !== null && derivP.indexOf('x') >= 0) pushRoute(out, 'math', 'Pseudo',
			'derivative of ' + trimEndChars(derivP, '?.'), 0.94, 'derivative request + polynomial');
		var toks = low.split(/\s+/);
		var pos = toks.indexOf('percent');
		if (pos >= 1 && toks[pos + 1] === 'of') {
			var pv = Number(toks[pos - 1]), xv = Number(trimEndChars(toks[pos + 2] || '', '?'));
			if (isFinite(pv) && toks[pos - 1] !== '' && isFinite(xv) && toks[pos + 2]) {
				pushRoute(out, 'math', 'Pseudo', fmtNumRoute(pv) + '% of ' + fmtNumRoute(xv),
					0.94, 'percent-of question');
				return;
			}
		}
		if (low.indexOf('what percent') >= 0 || low.indexOf('what percentage') >= 0) {
			var nums2 = toks.map(function (t) { return Number(trimEndChars(t, '?')); })
				.filter(function (v, i) { return isFinite(v) && /^-?[\d.]+$/.test(trimEndChars(toks[i], '?')); });
			if (nums2.length === 2) {
				pushRoute(out, 'math', 'Pseudo',
					'what percent is ' + fmtNumRoute(nums2[0]) + ' of ' + fmtNumRoute(nums2[1]),
					0.94, 'what-percent question');
				return;
			}
		}
		var arithP = payloadAfter(s, ['how much is ', 'what is ', "what's ", 'calculate ',
			'compute ', 'evaluate ']);
		if (arithP !== null) {
			var expr = wordMath(lower(arithP));
			if (expr) pushRoute(out, 'math', 'Pseudo', 'calculate ' + expr, 0.92,
				'arithmetic question + word operators');
		}
	}
	var UNIT_CANON = {};
	[['km', 'kilometer kilometers kilometre kilometres km'],
	 ['miles', 'mile miles mi'], ['m', 'meter meters metre metres m'],
	 ['cm', 'centimeter centimeters cm'], ['mm', 'millimeter millimeters mm'],
	 ['inches', 'inch inches in'], ['feet', 'foot feet ft'], ['yards', 'yard yards yd'],
	 ['kg', 'kilogram kilograms kg'], ['g', 'gram grams g'],
	 ['pounds', 'pound pounds lb lbs'], ['ounces', 'ounce ounces oz'],
	 ['hours', 'hour hours hr h'], ['minutes', 'minute minutes min'],
	 ['seconds', 'second seconds sec s'], ['days', 'day days'], ['weeks', 'week weeks'],
	 ['gb', 'gigabyte gigabytes gb'], ['tb', 'terabyte terabytes tb'],
	 ['mb', 'megabyte megabytes mb'], ['kb', 'kilobyte kilobytes kb'],
	 ['liters', 'liter liters litre litres l'], ['gallons', 'gallon gallons gal'],
	 ['celsius', 'celsius centigrade'], ['fahrenheit', 'fahrenheit'], ['kelvin', 'kelvin']]
		.forEach(function (pair) {
			pair[1].split(' ').forEach(function (u) { UNIT_CANON[u] = pair[0]; });
		});
	function unitCanon(u) {
		return u ? UNIT_CANON[trimEndChars(u, '?. ,')] || null : null;
	}
	function unitCandidates(s, low, out) {
		var toks = low.split(/\s+/);
		function num(t) {
			if (!t) return null;
			var v = Number(trimEndChars(t, '?,'));
			return isFinite(v) && /^-?[\d.]+$/.test(trimEndChars(t, '?,')) ? v : null;
		}
		if (toks.length >= 6 && toks[0] === 'how' && toks[1] === 'many') {
			var to = unitCanon(toks[2]), x = null, from = null;
			if (toks[3] === 'are' && toks[4] === 'in') { x = num(toks[5]); from = unitCanon(toks[6]); }
			else if (toks[3] === 'in') { x = num(toks[4]); from = unitCanon(toks[5]); }
			if (to && x !== null && from) {
				pushRoute(out, 'units', 'Pseudo',
					'convert ' + fmtNumRoute(x) + ' ' + from + ' to ' + to, 0.94,
					'how-many-units question');
				return;
			}
		}
		var clean = toks.filter(function (t) { return t !== 'degrees' && t !== 'degree'; });
		var parsed = null;
		if (clean.length === 5 && clean[0] === 'convert' && clean[3] === 'to')
			parsed = [num(clean[1]), unitCanon(clean[2]), unitCanon(clean[4])];
		else if (clean.length === 4 && (clean[2] === 'in' || clean[2] === 'to'))
			parsed = [num(clean[0]), unitCanon(clean[1]), unitCanon(clean[3])];
		if (parsed && parsed[0] !== null && parsed[1] && parsed[2])
			pushRoute(out, 'units', 'Pseudo',
				'convert ' + fmtNumRoute(parsed[0]) + ' ' + parsed[1] + ' to ' + parsed[2], 0.94,
				'unit conversion with long unit names');
	}
	function physicsCandidates(s, low, out) {
		var nums = low.split(/[\s,=?]+/).filter(function (t) { return /^-?[\d.]+$/.test(t); }).map(Number);
		if (low.indexOf('projectile') >= 0 && nums.length >= 2)
			pushRoute(out, 'physics', 'PseudoMore',
				'projectile: v=' + fmtNumRoute(nums[0]) + ' angle=' + fmtNumRoute(nums[1]), 0.92,
				'projectile question + velocity/angle');
		if (low.indexOf('pendulum') >= 0 && nums.length)
			pushRoute(out, 'physics', 'PseudoMore', 'pendulum: length=' + fmtNumRoute(nums[0]),
				0.92, 'pendulum question + length');
		if ((low.indexOf('free fall') >= 0 || low.indexOf('dropped from') >= 0 ||
			low.indexOf('drop from') >= 0) && nums.length)
			pushRoute(out, 'physics', 'PseudoMore', 'free fall: height=' + fmtNumRoute(nums[0]),
				0.92, 'free-fall question + height');
		if (low.indexOf('orbit') >= 0 && nums.length)
			pushRoute(out, 'physics', 'PseudoMore',
				'orbit: ' + (low.indexOf('altitude') >= 0 ? 'altitude' : 'radius') + '=' +
				fmtNumRoute(nums[0]), 0.92, 'orbit question + radius/altitude');
	}
	/* Generation-role hint only, not an answer route. */
	function isExplicitCodingRequest(q) {
		var low = lower(q), trimmed = low.replace(/^\s+/, '');
		if (low.indexOf('```') >= 0 || ['fn ', 'def ', 'class ']
			.some(function (m) { return trimmed.indexOf(m) === 0; })) return true;
		var tokens = low.split(/[^a-z0-9]+/).filter(Boolean);
		var hasAction = ['write', 'generate', 'implement', 'create', 'build', 'fix', 'debug',
			'refactor', 'complete', 'port', 'translate', 'review', 'lint', 'format', 'test']
			.some(function (v) { return tokens.indexOf(v) >= 0; });
		if (!hasAction) return false;
		var hasArtifact = ['code', 'function', 'method', 'class', 'script', 'program', 'snippet',
			'patch', 'bug', 'parser', 'module', 'library', 'api', 'endpoint', 'unit test', 'test case']
			.some(function (a) { return low.indexOf(a) >= 0; });
		var namedLanguage = ['rust', 'python', 'javascript', 'typescript', 'java', 'c++', 'c#',
			'go', 'gdscript', 'html', 'css', 'sql']
			.some(function (l) { return low.indexOf(l) >= 0; });
		var languageInContext = namedLanguage && [' in ', ' using ', ' with ']
			.some(function (c) { return low.indexOf(c) >= 0; });
		return hasArtifact || languageInContext;
		}
		/* Best route, or null to fail upward. Ambiguity (two different
		 * intents within ROUTE_MARGIN) declines rather than guessing. */
		var ROUTE_EXPLANATION_CANDIDATE_LIMIT = 8;
		function sortRouteCandidates(cands) {
			cands.sort(function (a, b) {
				return b.confidence - a.confidence || (a.intent < b.intent ? -1 : a.intent > b.intent ? 1 : 0);
			});
		}
		function routeDecision(cands) {
			if (!cands.length) return { selectedIndex: null, outcome: 'no-candidate', margin: null };
			var best = cands[0];
			var alternative = cands.filter(function (c) { return c.intent !== best.intent; })[0];
			var margin = alternative ? best.confidence - alternative.confidence : null;
			if (best.confidence < ROUTE_MIN_CONF) return { selectedIndex: null, outcome: 'below-confidence', margin: margin };
			if (margin !== null && margin < ROUTE_MARGIN) return { selectedIndex: null, outcome: 'ambiguous', margin: margin };
			return { selectedIndex: 0, outcome: 'routed', margin: margin };
		}
		function routeIntent(q) {
			var cands = routeCandidates(q);
			sortRouteCandidates(cands);
			var decision = routeDecision(cands);
			return decision.selectedIndex === null ? null : cands[decision.selectedIndex];
		}
		function explainRoute(q) {
			var guard = declineReason(q);
			var ranked = routeCandidates(q);
			sortRouteCandidates(ranked);
			var decision = routeDecision(ranked);
			var decline = guard;
			if (decline === null) {
				if (decision.outcome === 'no-candidate') decline = 'no-matching-mechanism';
				else if (decision.outcome === 'below-confidence') decline = 'below-confidence-threshold';
				else if (decision.outcome === 'ambiguous') decline = 'competing-intents-within-margin';
			}
			var candidateCount = ranked.length;
			return {
				outcome: guard !== null ? 'guarded' : decision.outcome,
				selected: decision.selectedIndex === null ? null : ranked[decision.selectedIndex],
				candidates: ranked.slice(0, ROUTE_EXPLANATION_CANDIDATE_LIMIT).map(function (candidate) {
					return {
						intent: candidate.intent, target: candidate.target,
						confidence: candidate.confidence, reason: candidate.reason
					};
				}),
				candidateCount: candidateCount,
				candidatesOmitted: Math.max(0, candidateCount - ROUTE_EXPLANATION_CANDIDATE_LIMIT),
				minimumConfidence: ROUTE_MIN_CONF,
				requiredIntentMargin: ROUTE_MARGIN,
				marginToAlternative: decision.margin,
				declineReason: decline
			};
		}

	/* ============================================================
	 * conversational.rs — classifier, sentiment, topic, forms,
	 * retrieval dialogue, Markov dialogue, template engine.
	 * (Extractive QA/summary/paraphrase ported below.)
	 * ============================================================ */
	function convNorm(q) {
		return trimEndChars(String(q == null ? '' : q).trim().toLowerCase()
			.split(/\s+/).filter(Boolean).join(' '), '?.!');
	}
	function convWords(q) {
		return convNorm(q).split(/[^\p{L}\p{N}']+/u).filter(Boolean);
	}
	var CONV_STOP = {};
	('the a an is are was were what how why when where who which do does did can could ' +
	 'i you me my your it this that to of in on for and or please tell about with at be am')
		.split(' ').forEach(function (w) { CONV_STOP[w] = true; });
	function stem(w) {
		var s = String(w).replace(/'s$/, '');
		var sufs = ['ing', 'ed', 'es'];
		for (var i = 0; i < sufs.length; i++) {
			var suf = sufs[i];
			if (s.length > suf.length + 2 && s.slice(-suf.length) === suf) {
				s = s.slice(0, -suf.length);
				if (s.length >= 2 && s[s.length - 1] === s[s.length - 2] &&
					'aeiou'.indexOf(s[s.length - 1]) < 0) s = s.slice(0, -1);
				return s;
			}
		}
		if (s.length > 3 && s[s.length - 1] === 's' && s.slice(-2) !== 'ss') s = s.slice(0, -1);
		return s;
	}
	function convContentWords(q) {
		return convWords(q).filter(function (w) { return !CONV_STOP[w]; }).map(stem);
	}

	/* Intent classification: (1) hashed-hypervector centroid cosine
	 * (HDC-512 bipolar token vectors summed per intent prototype),
	 * (2) compression distance (NCD over LZ77 length) to exemplar
	 * text. Confidence blends cosine + margin + NCD agreement. */
	var HDC_DIM = 512;
	function tokenVec(tok) {
		var v = new Int16Array(HDC_DIM);
		var h = hashSeed(tok);
		for (var i = 0; i < HDC_DIM; i++) {
			h ^= h >> 12n; h &= MASK64;
			h ^= (h << 25n) & MASK64; h &= MASK64;
			h ^= h >> 27n;
			var r = (h * 0x2545F4914F6CDD1Dn) & MASK64;
			v[i] = (r >> 63n) === 1n ? 1 : -1;
		}
		return v;
	}
	function hdcEmbed(q) {
		var v = new Float32Array(HDC_DIM);
		convWords(q).forEach(function (w) {
			var t = tokenVec(w);
			for (var i = 0; i < HDC_DIM; i++) v[i] += t[i];
		});
		var n = 0;
		for (var i = 0; i < HDC_DIM; i++) n += v[i] * v[i];
		n = Math.sqrt(n);
		if (n > 0) for (var j = 0; j < HDC_DIM; j++) v[j] /= n;
		return v;
	}
	function hdcCosine(a, b) {
		var s = 0;
		for (var i = 0; i < HDC_DIM; i++) s += a[i] * b[i];
		return s;
	}
	/* LZ77 match-length estimate (greedy, window 256). */
	function lzLen(data) {
		var i = 0, out = 0;
		while (i < data.length) {
			var start = Math.max(0, i - 256), best = 0;
			for (var j = start; j < i; j++) {
				var k = 0;
				while (i + k < data.length && data[j + k] === data[i + k] && k < 18) k++;
				if (k > best) best = k;
			}
			if (best >= 3) { out += 2; i += best; } else { out += 1; i += 1; }
		}
		return out;
	}
	function ncd(a, b) {
		var enc = new TextEncoder();
		var ca = lzLen(enc.encode(a)), cb = lzLen(enc.encode(b));
		var cab = lzLen(enc.encode(a + b));
		return (cab - Math.min(ca, cb)) / Math.max(ca, cb, 1);
	}
	var INTENT_EXAMPLES = [
		['greeting', ['hello there', 'hi how is it going', 'hey good morning', 'greetings friend']],
		['farewell', ['goodbye see you later', 'bye for now', 'see you tomorrow', 'good night']],
		['thanks', ['thank you so much', 'thanks a lot', 'appreciate it', 'many thanks']],
		['smalltalk', ['how are you doing today', 'how is your day', 'what is up', 'how do you feel']],
		['identity', ['who are you', 'what is your name', 'are you an ai', 'what are you']],
		['privacy', ['is this private', 'do you collect my data', 'are my chats harvested', 'do you harvest my data', 'is my data used for training', 'where does my data go']],
		['capabilities', ['what can you do', 'what are your capabilities', 'how can you help me', 'what do you do']],
		['summarize', ['summarize this text', 'give me a summary', 'tldr of this', 'shorten this passage']],
		['paraphrase', ['paraphrase this sentence', 'reword this please', 'say this differently', 'rewrite this in other words']],
		['clarify', ['what do you mean', 'i do not understand', 'can you clarify that', 'that is confusing']],
		['repeat', ['say that again', 'repeat please', 'what did you say', 'come again']],
		['topic-query', ['what were we talking about', 'what is the topic', 'where were we']],
		['sentiment', ['i feel sad today', 'i am so happy', 'this is frustrating', 'i am angry about this']],
		['affirm', ['yes exactly', 'yeah sure', 'correct', 'sounds good']],
		['negate', ['no not that', 'nope wrong', 'never mind', 'that is not right']],
	];
	var intentPrototypes = null;
	function buildPrototypes() {
		intentPrototypes = INTENT_EXAMPLES.map(function (pair) {
			var proto = new Float32Array(HDC_DIM);
			pair[1].forEach(function (ex) {
				var e = hdcEmbed(ex);
				for (var i = 0; i < HDC_DIM; i++) proto[i] += e[i];
			});
			var n = 0;
			for (var i = 0; i < HDC_DIM; i++) n += proto[i] * proto[i];
			n = Math.sqrt(n);
			if (n > 0) for (var j = 0; j < HDC_DIM; j++) proto[j] /= n;
			return { intent: pair[0], proto: proto, exemplars: pair[1].join(' ') };
		});
	}
	function classifyIntent(text) {
		if (!intentPrototypes) buildPrototypes();
		var e = hdcEmbed(text);
		var scored = intentPrototypes.map(function (p) {
			return { intent: p.intent, cos: hdcCosine(e, p.proto), ncd: ncd(convNorm(text), p.exemplars) };
		}).sort(function (a, b) { return b.cos - a.cos; });
		var margin = scored[0].cos - scored[1].cos;
		var ncdBest = scored.slice().sort(function (a, b) { return a.ncd - b.ncd; })[0].intent;
		var agree = ncdBest === scored[0].intent ? 0.1 : 0;
		var conf = Math.min(0.98, Math.max(0,
			0.55 * Math.max(0, scored[0].cos) + 0.9 * Math.max(0, margin) + agree));
		return { intent: conf < 0.30 ? 'unknown' : scored[0].intent, confidence: conf };
	}

	/* Sentiment rules: lexicon + negation/intensifiers, [-1, 1]. */
	var POS = {}, NEG = {}, INTENSIFY = {};
	('happy great good love awesome excellent glad wonderful fantastic pleased joy brilliant ' +
	 'thanks thank nice cool perfect excited proud calm hopeful').split(' ')
		.forEach(function (w) { POS[w] = true; });
	('sad bad hate awful terrible angry frustrated frustrating annoyed worried anxious tired ' +
	 'hurt lonely depressed miserable furious upset scared afraid boring stupid broken wrong fail failed')
		.split(' ').forEach(function (w) { NEG[w] = true; });
	'very so really extremely totally absolutely incredibly'.split(' ')
		.forEach(function (w) { INTENSIFY[w] = true; });
	function sentiment(text) {
		var score = 0, hits = 0, negate = false, boost = 1;
		convWords(text).forEach(function (w) {
			if (['not', 'no', 'never', "don't", 'dont', "can't", 'cant', "isn't", "aren't"].indexOf(w) >= 0) {
				negate = true; return;
			}
			if (INTENSIFY[w]) { boost = 1.6; return; }
			var v = POS[w] ? 1 : NEG[w] ? -1 : 0;
			if (v !== 0) {
				score += v * boost * (negate ? -1 : 1);
				hits++; negate = false; boost = 1;
			}
		});
		return hits === 0 ? 0 : Math.min(1, Math.max(-1, score / hits));
	}
	function crisisWording(q) {
		var n = convNorm(q);
		return ['kill myself', 'end my life', 'want to die', 'suicide', 'hurt myself',
			'self harm', 'no reason to live'].some(function (p) { return n.indexOf(p) >= 0; });
	}

	/* Topic tracking lexicon. */
	var TOPICS = [
		['coding', 'code rust python bug function compile program software git api debug error'],
		['models', 'model seed expert token training weights quant llm inference chimera keimkern'],
		['hardware', 'gpu cpu ram vram disk storage phone laptop 3070 android'],
		['schedule', 'meeting calendar reminder tomorrow deadline appointment schedule'],
		['writing', 'write essay story book chapter draft poem letter'],
		['music', 'music song album guitar playlist listen'],
		['food', 'food recipe cook dinner lunch restaurant'],
		['travel', 'travel flight hotel trip vacation train'],
	].map(function (p) { return [p[0], p[1].split(' ')]; });
	function detectTopic(q) {
		var ws = {};
		convWords(q).forEach(function (w) { ws[w] = true; });
		var best = null, bestCount = 0;
		TOPICS.forEach(function (pair) {
			var c = pair[1].filter(function (k) { return ws[k]; }).length;
			if (c > bestCount) { bestCount = c; best = pair[0]; }
		});
		return best;
	}
	/* topic(text, chunks): text first; chunks only break a miss. */
	function topic(text, chunks) {
		return detectTopic(text) ||
			(chunks && chunks.length ? detectTopic(chunkTexts(chunks).join(' ')) : null);
	}

	/* Slot-filling forms (reminder / meeting / bug-report). */
	var BUILTIN_FORMS = [
		{ name: 'reminder', doneTemplate: 'Reminder set: {what} — {when}.', slots: [
			{ name: 'what', kind: 'text', prompt: 'What should I remind you about?' },
			{ name: 'when', kind: 'when', prompt: 'When should I remind you?' }] },
		{ name: 'meeting', doneTemplate: 'Meeting noted: with {who}, {when}{where_suffix}.', slots: [
			{ name: 'who', kind: 'who', prompt: 'Who is the meeting with?' },
			{ name: 'when', kind: 'when', prompt: 'When is the meeting?' }] },
		{ name: 'bug-report', doneTemplate: 'Bug report drafted — Title: {title}. Steps: {steps}.', slots: [
			{ name: 'title', kind: 'text', prompt: 'What is the bug title?' },
			{ name: 'steps', kind: 'text', prompt: 'What are the steps to reproduce it?' }] },
	];
	function validSlot(kind, v) {
		var n = convNorm(v);
		if (!n) return false;
		if (kind === 'text' || kind === 'who') return n.length >= 2;
		if (kind === 'email') return n.indexOf('@') >= 0 && n.indexOf('.') >= 0;
		if (kind === 'number') return /\d/.test(n);
		if (kind === 'when') return /\d/.test(n) || ['today', 'tomorrow', 'tonight', 'monday',
			'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'morning',
			'afternoon', 'evening', 'noon', 'next week']
			.some(function (d) { return n.indexOf(d) >= 0; });
		return false;
	}
	function splitWhen(rest) {
		var low = lower(rest);
		var markers = [' tomorrow', ' today', ' tonight', ' on monday', ' on tuesday',
			' on wednesday', ' on thursday', ' on friday', ' on saturday', ' on sunday',
			' next week', ' at '];
		for (var i = 0; i < markers.length; i++) {
			var pos = low.indexOf(markers[i]);
			if (pos >= 0) {
				var what = rest.slice(0, pos).trim().replace(/,+$/, '');
				var when = rest.slice(pos).trim().replace(/^on /, '').trim();
				if (validSlot('when', when)) return [what, when];
			}
		}
		return [rest.trim().replace(/\.+$/, ''), null];
	}

	/* Retrieval dialogue: TF-IDF cosine over verified QA only;
	 * unverified text is never stored. Bar 0.55 (Rust). */
	function RetrievalDialogue() { this.entries = []; }
	RetrievalDialogue.prototype.learnVerified = function (q, a) {
		var nq = convNorm(q);
		for (var i = 0; i < this.entries.length; i++) {
			if (convNorm(this.entries[i].question) === nq) { this.entries[i].answer = a; return; }
		}
		this.entries.push({ question: q, answer: a });
	};
	RetrievalDialogue.prototype.search = function (q) {
		if (!this.entries.length) return null;
		var qw = {};
		convContentWords(q).forEach(function (w) { qw[w] = true; });
		var qkeys = Object.keys(qw);
		if (!qkeys.length) return null;
		var entries = this.entries, n = entries.length;
		function idf(w) {
			var df = entries.filter(function (e) {
				return convContentWords(e.question).indexOf(w) >= 0;
			}).length;
			return Math.log((n + 1) / (df + 1)) + 1;
		}
		var qnorm = Math.sqrt(qkeys.reduce(function (a, w) { return a + idf(w) * idf(w); }, 0));
		var best = null;
		entries.forEach(function (e) {
			var ew = {};
			convContentWords(e.question).forEach(function (w) { ew[w] = true; });
			var ekeys = Object.keys(ew);
			var enorm = Math.sqrt(ekeys.reduce(function (a, w) { return a + idf(w) * idf(w); }, 0));
			if (!enorm || !qnorm) return;
			var dot = qkeys.filter(function (w) { return ew[w]; })
				.reduce(function (a, w) { return a + idf(w) * idf(w); }, 0);
			var cos = dot / (qnorm * enorm);
			if (!best || cos > best.confidence) best = { text: e.answer, confidence: cos };
		});
		return best && best.confidence >= 0.55 ? best : null;
	};

	/* Markov dialogue: order-2, deterministic argmax, confidence =
	 * mean winner share; None when unknown or too ambiguous. */
	function MarkovDialogue(corpus) {
		this.map = {};
		this.bytes = 0;
		var self = this;
		(corpus || []).forEach(function (line) {
			var ws = convWords(line);
			for (var i = 0; i + 2 < ws.length; i++) {
				var key = ws[i] + ' ' + ws[i + 1];
				self.map[key] = self.map[key] || {};
				self.map[key][ws[i + 2]] = (self.map[key][ws[i + 2]] || 0) + 1;
				self.bytes += utf8Len(ws[i + 2]) + 16;
			}
		});
	}
	MarkovDialogue.prototype.continuePhrase = function (prompt, maxWords) {
		var ws = convWords(prompt);
		if (ws.length < 2) return null;
		var out = [], shares = [];
		for (var step = 0; step < maxWords; step++) {
			var nexts = this.map[ws[ws.length - 2] + ' ' + ws[ws.length - 1]];
			if (!nexts) break;
			var cands = Object.keys(nexts).map(function (w) { return [w, nexts[w]]; })
				.sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : 1); });
			var total = cands.reduce(function (a, c) { return a + c[1]; }, 0);
			shares.push(cands[0][1] / total);
			out.push(cands[0][0]);
			ws.push(cands[0][0]);
		}
		if (!out.length) return null;
		var conf = shares.reduce(function (a, b) { return a + b; }, 0) / shares.length;
		if (conf < 0.5) return null;
		return { text: trimEndChars(prompt, '. ') + ' ' + out.join(' '), confidence: conf };
	};
	var MARKOV_CORPUS = [
		'thank you very much for your help today', 'thank you very much for asking',
		'good morning how are you doing today', 'good morning how are you feeling',
		'i am doing well thanks for asking', 'let me know if you need anything else',
		'let me know if you need more help', 'that sounds good to me',
		'that sounds good lets do it', 'see you later take care',
		'see you later have a good day',
	];


	/* Extractive summary / QA / paraphrase (conversational.rs
	 * sentences/extractive_summary/extractive_qa/capitalized_span/
	 * date_span/paraphrase, verbatim thresholds and span rules). */
	function convSentences(text) {
		return String(text == null ? '' : text).split(/[.!?]/)
			.map(function (x) { return x.trim(); })
			.filter(function (x) { return x.split(/\s+/).filter(Boolean).length >= 3; });
	}
	function extractiveSummary(text, maxSentences) {
		var sents = convSentences(text);
		if (sents.length < 2) return null;
		var tf = {};
		convContentWords(text).forEach(function (w) { tf[w] = (tf[w] || 0) + 1; });
		var scored = sents.map(function (sent, i) {
			var ws = convContentWords(sent);
			var score = ws.reduce(function (a, w) { return a + (tf[w] || 0); }, 0) /
				Math.max(1, ws.length);
			return [i, score];
		});
		/* Rust sort_by is stable: equal scores keep original order. */
		scored.sort(function (a, b) { return b[1] - a[1]; });
		var keep = scored.slice(0, Math.min(maxSentences, sents.length))
			.map(function (x) { return x[0]; }).sort(function (a, b) { return a - b; });
		return keep.map(function (i) { return sents[i]; }).join('. ') + '.';
	}
	function capitalizedSpan(s) {
		var best = [], cur = [];
		String(s).split(/\s+/).filter(Boolean).forEach(function (w, i) {
			var clean = w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
			var cap = /^[A-Z]/.test(clean);
			if (cap && i > 0) cur.push(clean);
			else {
				if (cur.length > best.length) best = cur.slice();
				cur = [];
			}
		});
		if (cur.length > best.length) best = cur;
		return best.length ? best.join(' ') : null;
	}
	function dateSpan(s) {
		var months = ['january', 'february', 'march', 'april', 'may', 'june',
			'july', 'august', 'september', 'october', 'november', 'december'];
		var ws = String(s).split(/\s+/).filter(Boolean);
		for (var i = 0; i < ws.length; i++) {
			var clean = ws[i].replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase();
			if (months.indexOf(clean) >= 0) {
				var span = [ws[i].replace(/^,+|,+$/g, '')];
				if (ws[i + 1] && /\d/.test(ws[i + 1]))
					span.push(ws[i + 1].replace(/^,+|,+$/g, ''));
				if (ws[i + 2] && (ws[i + 2].match(/\d/g) || []).length === 4)
					span.push(ws[i + 2].replace(/^,+|,+$/g, ''));
				return span.join(' ');
			}
			if ((clean.match(/\d/g) || []).length === 4 && clean.length === 4) return clean;
		}
		return null;
	}
	function extractiveQa(context, question) {
		var sents = convSentences(context);
		if (!sents.length) return null;
		var qw = {};
		convContentWords(question).forEach(function (w) { qw[w] = true; });
		var qkeys = Object.keys(qw);
		if (!qkeys.length) return null;
		var best = null;
		sents.forEach(function (sent) {
			var sw = {};
			convContentWords(sent).forEach(function (w) { sw[w] = true; });
			var overlap = qkeys.filter(function (w) { return sw[w]; }).length;
			var score = overlap / Math.sqrt(qkeys.length) /
				Math.sqrt(Math.max(1, Object.keys(sw).length));
			if (!best || score > best.score) best = { text: sent, score: score };
		});
		if (!best || best.score < 0.18) return null;
		var q = convNorm(question), span = null;
		if (q.indexOf('who') === 0) span = capitalizedSpan(best.text);
		else if (q.indexOf('when') === 0) span = dateSpan(best.text);
		else if (q.indexOf('how many') === 0 || q.indexOf('how much') === 0) {
			var toks = best.text.split(/\s+/).filter(Boolean);
			var adjacent = null;
			for (var i = 0; i + 1 < toks.length; i++) {
				if (/\d/.test(toks[i]) && qw[stem(convNorm(toks[i + 1]))]) {
					adjacent = toks[i]; break;
				}
			}
			var picked = adjacent || toks.filter(function (w) { return /\d/.test(w); })[0];
			span = picked ? picked.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '') : null;
		} else if (q.indexOf('where') === 0) {
			var lowSent = lower(best.text), preps = [' in ', ' at ', ' from '];
			for (var pi = 0; pi < preps.length && !span; pi++) {
				var at = lowSent.indexOf(preps[pi]);
				if (at >= 0) span = capitalizedSpan(best.text.slice(at + preps[pi].length));
			}
		}
		var conf = Math.min(0.55 + best.score, 0.95);
		return span
			? { text: span, confidence: conf }
			: { text: best.text, confidence: conf * 0.9 };
	}
	var CONV_SYNONYMS = { big: 'large', small: 'compact', fast: 'quick',
		happy: 'glad', sad: 'unhappy', good: 'solid', bad: 'poor',
		important: 'key', use: 'apply', make: 'build', get: 'obtain',
		show: 'display', help: 'assist', start: 'begin', end: 'finish',
		buy: 'purchase', ask: 'inquire', tell: 'inform', need: 'require',
		want: 'wish for', very: 'highly', really: 'truly', often: 'frequently',
		always: 'invariably' };
	function convParaphrase(text) {
		var changed = false, out = [];
		String(text == null ? '' : text).split(/\s+/).filter(Boolean).forEach(function (w) {
			var punct = (w.match(/[^\p{L}\p{N}]+$/u) || [''])[0];
			var core = punct ? w.slice(0, -punct.length) : w;
			var low = lower(core);
			if (low === 'please') { changed = true; return; }
			var replaced = { "don't": 'do not', "can't": 'cannot', "won't": 'will not',
				"it's": 'it is', "i'm": 'I am', "you're": 'you are' }[low] ||
				CONV_SYNONYMS[low] || null;
			if (replaced) {
				changed = true;
				out.push((/^[A-Z]/.test(core) ? titleCase(replaced) : replaced) + punct);
			} else out.push(w);
		});
		return changed && out.length ? out.join(' ') : null;
	}
	/* Persona config: a name string (Rust ConversationalEngine::new)
	 * or {personaName, personaVoice} from plugin settings/export.
	 * Voice is the site owner's style text, surfaced in identity /
	 * capabilities answers; it never alters factual tiers. */
	function normalizePersona(persona) {
		var name = '', voice = '';
		if (typeof persona === 'string') name = persona;
		else if (persona && typeof persona === 'object') {
			name = persona.personaName || persona.name || '';
			voice = persona.personaVoice || persona.voice || '';
		}
		name = String(name || '').replace(/[\u0000-\u001f\u007f]/g, ' ')
			.replace(/\s+/g, ' ').trim().slice(0, 80);
		voice = String(voice || '').replace(/[\u0000-\u001f\u007f]/g, ' ')
			.replace(/\s+/g, ' ').trim().slice(0, 500);
		if (name === 'StanPress AI') name = ''; /* legacy default -> original name */
		return { personaName: name || 'Orion-Synthexis', personaVoice: voice };
	}

	function ConversationalEngine(persona) {
		var cfg = normalizePersona(persona);
		this.personaName = cfg.personaName;
		this.personaVoice = cfg.personaVoice;
		this.state = { turns: 0, userName: null, slots: {}, topicStack: [],
			sentimentEma: 0, lastIntent: null, lastAnswer: null, lastMechanism: null,
			userHistory: [], contextPassage: null };
		this.retrieval = new RetrievalDialogue();
		this.markov = new MarkovDialogue(MARKOV_CORPUS);
		this.forms = BUILTIN_FORMS;
		this.pending = null;
		this.rotation = 0;
		this.stats = {};
		this.escalations = 0;
	}
	ConversationalEngine.prototype.topic = function () {
		return this.state.topicStack[this.state.topicStack.length - 1] || null;
	};
	ConversationalEngine.prototype.pushTopic = function (t) {
		if (this.topic() !== t) {
			this.state.topicStack.push(t);
			if (this.state.topicStack.length > 8) this.state.topicStack.shift();
		}
	};
	ConversationalEngine.prototype.finish = function (a) {
		if (a && a.confidence >= 0.6) {
			this.stats[a.mechanism] = (this.stats[a.mechanism] || 0) + 1;
			this.state.lastAnswer = a.text;
			this.state.lastMechanism = a.mechanism;
			this.state.lastIntent = a.intent;
			return a;
		}
		this.escalations++;
		return null;
	};
	ConversationalEngine.prototype.rotate = function (options) {
		return options[this.rotation++ % options.length];
	};
	ConversationalEngine.prototype.nameSuffix = function () {
		return this.state.userName ? ', ' + this.state.userName : '';
	};
	/* Reconfigure persona in place (chat/widget config arriving
	 * after the shared engine exists); dialogue state is kept. */
	ConversationalEngine.prototype.setPersona = function (persona) {
		var cfg = normalizePersona(persona);
		this.personaName = cfg.personaName;
		this.personaVoice = cfg.personaVoice;
		return this;
	};
	ConversationalEngine.prototype.voiceSuffix = function () {
		return this.personaVoice ? ' Voice: ' + this.personaVoice : '';
	};
	/* resident_bytes / panel_lines (conversational.rs): 16384 code/
	 * tables estimate + classifier prototypes (HDC_DIM*4 + exemplar
	 * text + 32 each) + retrieval entries + Markov bytes + history
	 * and slots. Byte lengths are UTF-8, as in Rust String::len. */
	function utf8Len(s) { return new TextEncoder().encode(String(s)).length; }
	ConversationalEngine.prototype.residentBytes = function () {
		if (!intentPrototypes) buildPrototypes();
		var classifierBytes = intentPrototypes.reduce(function (a, p) {
			return a + HDC_DIM * 4 + utf8Len(p.exemplars) + 32;
		}, 0);
		var retrievalBytes = this.retrieval.entries.reduce(function (a, e) {
			return a + utf8Len(e.question) + utf8Len(e.answer) + 48;
		}, 0);
		var markovBytes = this.markov.bytes || 0;
		var historyBytes = this.state.userHistory.reduce(function (a, h) {
			return a + utf8Len(h) + 32;
		}, 0);
		var slotBytes = Object.keys(this.state.slots).reduce(function (a, k) {
			return a + utf8Len(k) + utf8Len(this.state.slots[k]) + 48;
		}.bind(this), 0);
		return 16384 + classifierBytes + retrievalBytes + markovBytes +
			historyBytes + slotBytes;
	};
	ConversationalEngine.prototype.panelLines = function () {
		var lines = ['Conversational tier: ' + this.state.turns + ' turns, ' +
			this.escalations + ' escalations, resident ' + this.residentBytes() + ' B'];
		var stats = this.stats;
		Object.keys(stats).sort().forEach(function (m) {
			lines.push('  ' + m + ': ' + stats[m]);
		});
		if (this.topic()) lines.push('  topic: ' + this.topic());
		return lines;
	};
	function convAns(text, confidence, mechanism, intent) {
		return { text: text, confidence: confidence, mechanism: mechanism, intent: intent };
	}
	ConversationalEngine.prototype.formPromptOrDone = function (intent) {
		var pending = this.pending;
		var missing = pending.spec.slots.filter(function (sl) {
			return !(sl.name in pending.filled);
		})[0];
		if (missing) return convAns(missing.prompt, 0.95, 'slot-filling', intent);
		var out = pending.spec.doneTemplate;
		Object.keys(pending.filled).forEach(function (k) {
			out = out.split('{' + k + '}').join(pending.filled[k]);
		});
		out = out.replace('{where_suffix}', pending.filled.where ? ' at ' + pending.filled.where : '');
		var self = this;
		Object.keys(pending.filled).forEach(function (k) {
			self.state.slots[pending.spec.name + '.' + k] = pending.filled[k];
		});
		this.pending = null;
		return convAns(out, 0.97, 'slot-filling', intent);
	};
	ConversationalEngine.prototype.tryFormStart = function (q, n) {
		var formName = n.indexOf('remind me') >= 0 ? 'reminder'
			: (n.indexOf('schedule a meeting') >= 0 || n.indexOf('set up a meeting') >= 0 ||
				n.indexOf('book a meeting') >= 0) ? 'meeting'
			: (n.indexOf('bug report') >= 0 || n.indexOf('report a bug') >= 0) ? 'bug-report'
			: null;
		if (!formName) return null;
		var spec = this.forms.filter(function (f) { return f.name === formName; })[0];
		var pending = { spec: spec, filled: {}, lastFilled: null };
		if (formName === 'reminder') {
			var i = n.indexOf('remind me to ');
			if (i >= 0) {
				var parts = splitWhen(q.slice(i + 13));
				if (parts[0]) { pending.filled.what = parts[0]; pending.lastFilled = 'what'; }
				if (parts[1]) { pending.filled.when = parts[1]; pending.lastFilled = 'when'; }
			}
		}
		if (formName === 'meeting') {
			var j = n.indexOf('meeting with ');
			if (j >= 0) {
				var rest = q.slice(j + 13);
				/* take_while alphabetic, max 2 (Rust) */
				var who = [];
				var toks = rest.split(/\s+/);
				for (var ti = 0; ti < Math.min(2, toks.length) && /^[A-Za-z]+$/.test(toks[ti]); ti++) who.push(toks[ti]);
				if (who.length) {
					pending.filled.who = titleCase(who.join(' '));
					pending.lastFilled = 'who';
				}
				var when = splitWhen(rest)[1];
				if (when) { pending.filled.when = when; pending.lastFilled = 'when'; }
			}
		}
		this.pending = pending;
		return this.formPromptOrDone('form-start');
	};
	ConversationalEngine.prototype.formTurn = function (q, n) {
		if (['cancel', 'never mind', 'nevermind', 'forget it', 'stop'].indexOf(n) >= 0) {
			this.pending = null;
			return convAns('Cancelled — form discarded.', 0.96, 'slot-filling', 'cancel');
		}
		if (n.indexOf('actually ') === 0 && this.pending.lastFilled) {
			var rest = n.slice(9);
			var idx = lower(q).indexOf(rest);
			this.pending.filled[this.pending.lastFilled] =
				(idx >= 0 ? q.slice(idx) : rest).trim();
			return this.formPromptOrDone('correction');
		}
		var pending = this.pending;
		var slot = pending.spec.slots.filter(function (sl) { return !(sl.name in pending.filled); })[0];
		if (!slot) return null;
		if (!validSlot(slot.kind, q))
			return convAns("I couldn't use that as the " + slot.name + ' — ' + slot.prompt + '.',
				0.9, 'slot-filling', 'form-fill');
		pending.filled[slot.name] = q.trim();
		pending.lastFilled = slot.name;
		return this.formPromptOrDone('form-fill');
	};
	ConversationalEngine.prototype.templateFor = function (intent, conf, n) {
		var name = this.nameSuffix();
		if (intent === 'greeting' && conf >= 0.4)
			return convAns(this.rotate(['Hello{name}! What can I do for you?',
				"Hi{name}! Good to see you. What's on your mind?", 'Hey{name}! Ready when you are.'])
				.replace('{name}', name), 0.95, 'smalltalk-template', 'greeting');
		if (intent === 'farewell' && conf >= 0.4)
			return convAns(this.rotate(['Goodbye{name} — talk soon.', 'See you later{name}. Take care.'])
				.replace('{name}', name), 0.95, 'smalltalk-template', 'farewell');
		if (intent === 'thanks' && conf >= 0.4)
			return convAns(this.rotate(["You're welcome{name}.",
				"Anytime{name} — that's what I'm here for.", 'Happy to help{name}.'])
				.replace('{name}', name), 0.95, 'smalltalk-template', 'thanks');
		if (intent === 'smalltalk' && conf >= 0.4) {
			var mood = this.state.sentimentEma < -0.2
				? ' You sound a bit down, though — everything okay?' : '';
			return convAns("I'm doing well, thanks for asking" + name +
				'. Running light: most of this conversation is handled by deterministic tiers, ' +
				'no big model awake.' + mood, 0.93, 'smalltalk-template', 'smalltalk');
		}
		if (intent === 'identity' && conf >= 0.4)
			return convAns("I'm " + this.personaName +
				", Stanley's combined intelligence: a small procedural core " +
				'conducting seeded flagship experts that stay on disk until needed. ' +
				"Right now you're talking to my conversational tier — templates and " +
				'retrieval, no generation. ' + this.personaName +
				' is an Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute. ' +
				this.personaName + ' runs locally in your browser. Your personal Knowledge Packs and chats stay on your device — the website you are visiting never harvests them to improve this AI or to help build other AI.' + this.voiceSuffix(),
				0.96, 'persona-template', 'identity');
		if (intent === 'privacy' && conf >= 0.4)
			return convAns(this.personaName +
				' runs locally in your browser. Your personal Knowledge Packs ' +
				'and chats stay on your device — the website you are visiting ' +
				'never harvests them to improve this AI or to help build ' +
				'other AI.' + this.voiceSuffix(),
				0.96, 'privacy-template', 'privacy');
		if (intent === 'capabilities' && conf >= 0.4)
			return convAns('Without waking a generated model I can: chat and track topics, ' +
				'fill forms (reminders, meetings, bug reports), recall verified answers, ' +
				'summarize and paraphrase extractively, answer questions from a passage ' +
				'you give me, and clarify vague requests. Coding, open-ended writing, ' +
				'and hard reasoning escalate to the seeded experts.' + this.voiceSuffix(),
				0.94, 'persona-template', 'capabilities');
		if (intent === 'affirm' && conf >= 0.45 && wordCount(n) <= 4)
			return convAns('Great' + name + ' — continuing.', 0.85, 'smalltalk-template', 'affirm');
		if (intent === 'negate' && conf >= 0.45 && wordCount(n) <= 4)
			return convAns('Understood — scratch that. What would you like instead?',
				0.85, 'smalltalk-template', 'negate');
		return null;
	};
	/* Deep conversational layer (conversational.rs deep_answer,
	 * ~1,100 lines in Rust): entity/fact memory, follow-ups and
	 * backchannel, empathy/reflective listening, persona
	 * consistency, topic shifts, clarification/correction, advice
	 * frameworks, recap. Deterministic templates + dialogue state
	 * only; open-ended/opinion requests still decline upward.
	 * Tables below are the Rust tables verbatim (persona name and
	 * user-name suffix interpolated as in Rust). */
	var DEEP_CAPTURES = [
		[['my dog is named ', "my dog's name is ", 'my dogs name is ',
			'i have a dog named ', 'my puppy is named '], 'fact.dog',
			"Biscuit noted — wait, {v} noted. I'll remember your dog is {v}."],
		[['my cat is named ', "my cat's name is ", 'my cats name is ',
			'i have a cat named ', 'my kitten is named '], 'fact.cat',
			"{v} — noted. I'll remember your cat is {v}."],
		[['my pet is named ', "my pet's name is "], 'fact.pet',
			"{v} — noted, I'll remember your pet."],
		[['i live in ', "i'm from ", 'i am from ', 'i moved to '], 'fact.home',
			"{v} — noted. I'll remember you live in {v}."],
		[['i work as a ', 'i work as an ', 'my job is ', "i'm a ", 'i am a '],
			'fact.job', "A {v} — noted. I'll remember what you do."],
		[['my favorite color is ', 'my favourite color is ',
			'my favorite colour is '], 'fact.favorite_color',
			'{v} — good choice. Noted as your favorite color.'],
		[['my favorite food is ', 'my favourite food is '], 'fact.favorite_food',
			'{v} — noted as your favorite food.'],
		[['my favorite movie is ', 'my favourite movie is ',
			'my favorite film is '], 'fact.favorite_movie',
			'{v} — noted as your favorite movie.'],
		[['my favorite book is ', 'my favourite book is '], 'fact.favorite_book',
			'{v} — noted as your favorite book.'],
		[['my favorite song is ', 'my favourite song is '], 'fact.favorite_song',
			'{v} — noted as your favorite song.'],
		[['my birthday is ', 'i was born on '], 'fact.birthday',
			"{v} — noted. I'll remember your birthday."],
		[['i am learning ', "i'm learning ", 'i am studying ', "i'm studying "],
			'fact.learning',
			'Learning {v} — nice. Ask me to quiz you or explain concepts as you go.'],
		[['my goal is to ', 'my goal is ', 'i want to learn '], 'fact.goal',
			'Goal noted: {v}. Small daily steps beat rare marathons — want a plan?'],
		[['i love ', 'i really like ', 'i like '], 'fact.likes',
			'Noted — you like {v}.'],
		[['i hate ', 'i dislike ', "i can't stand "], 'fact.dislikes',
			"Noted — {v} is not your thing. I'll steer clear."],
	];
	/* "i am a <job>" only for known job-ish words (Rust JOBS). */
	var DEEP_JOBS = ('teacher engineer developer programmer designer doctor ' +
		'nurse writer student chef driver artist musician scientist lawyer ' +
		'farmer electrician plumber mechanic manager analyst researcher author')
		.split(' ');
	var DEEP_RECALLS = [
		[["what is my dog's name", "what's my dog's name", 'what is my dogs name',
			'what is my dog called'], 'fact.dog', 'Your dog is {v}.'],
		[["what is my cat's name", "what's my cat's name", 'what is my cat called',
			"what's my cat called"], 'fact.cat', 'Your cat is {v}.'],
		[['where do i live', 'where am i from'], 'fact.home', 'You live in {v}.'],
		[['what is my favorite color', "what's my favorite color",
			'what is my favourite color'], 'fact.favorite_color',
			'Your favorite color is {v}.'],
		[['what is my favorite food'], 'fact.favorite_food',
			'Your favorite food is {v}.'],
		[['what is my favorite movie'], 'fact.favorite_movie',
			'Your favorite movie is {v}.'],
		[['what is my favorite book'], 'fact.favorite_book',
			'Your favorite book is {v}.'],
		[['what do i do for work', 'what is my job', 'what do i do for a living'],
			'fact.job', 'You work as a {v}.'],
		[['how old am i'], 'fact.age', "You're {v}."],
		[['when is my birthday'], 'fact.birthday', 'Your birthday is {v}.'],
		[['what am i learning', 'what am i studying'], 'fact.learning',
			"You're learning {v}."],
		[['what is my goal'], 'fact.goal', 'Your goal: {v}.'],
		[['what do i like', 'what do i love'], 'fact.likes', 'You like {v}.'],
		[['what do i dislike', 'what do i hate'], 'fact.dislikes',
			"You're not a fan of {v}."],
	];
	var DEEP_FACT_LABELS = [
		['fact.dog', 'your dog is'], ['fact.cat', 'your cat is'],
		['fact.pet', 'your pet is'], ['fact.home', 'you live in'],
		['fact.job', 'you work as a'],
		['fact.favorite_color', 'your favorite color is'],
		['fact.favorite_food', 'your favorite food is'],
		['fact.learning', "you're learning"], ['fact.goal', 'your goal is'],
		['fact.likes', 'you like'], ['fact.age', "you're"],
	];
	/* Persona consistency (honest pseudo-AI); {persona}/{name} slots. */
	var DEEP_PERSONA = [
		[['are you human', 'are you a human', 'are you a person'],
			"No — I'm {persona}, software: deterministic pseudo-AI tiers " +
			"plus seeded models on disk. Not human, and I won't pretend otherwise."],
		[['are you an ai', 'are you ai', 'are you a robot', 'are you a chatbot',
			'are you real'],
			"I'm real software, yes — {persona}. Part pseudo-AI (templates, " +
			'retrieval, symbolic engines), part seeded generated models that ' +
			'wake only when needed. {persona} is an Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute. {persona} runs locally in your browser. Your personal Knowledge Packs and chats stay on your device — the website you are visiting never harvests them to improve this AI or to help build other AI.'],
		[['do you have feelings', 'do you feel', 'are you conscious',
			'are you sentient', 'do you have emotions'],
			"I don't have feelings or consciousness — I recognize sentiment " +
			"in your words and respond with templates designed to be helpful, " +
			"but there's no inner experience behind them."],
		[['who made you', 'who created you', 'who built you',
			'who is your creator'],
			'Stanley Garland built me as part of STANBEYOND / Synthexis ' +
			'KeimKern Studio — a hybrid pseudo-AI and seeded-model engine ' +
			'that runs light on RAM. {persona} is an Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute. {persona} runs locally in your browser. Your personal Knowledge Packs and chats stay on your device — the website you are visiting never harvests them to improve this AI or to help build other AI.'],
		[['is this private', 'do you collect my data', 'are my chats harvested',
			'do you harvest', 'used for training', 'where does my data go',
			'do you send my data', 'is my data safe'],
			'{persona} runs locally in your browser. Your personal Knowledge Packs and chats stay on your device — the website you are visiting never harvests them to improve this AI or to help build other AI.'],
		[['how old are you', 'what is your age'],
			"I don't have an age like a person — I'm a young build, still " +
			'being assembled piece by piece.'],
		[['where do you live', 'where are you'],
			'I live wherever this app runs — on your device or your machine, ' +
			'not in a big data center by default.'],
		[['do you sleep', 'do you eat', 'do you get tired', 'do you get hungry'],
			'No sleep, no food, no tiredness — I just idle at near-zero RAM ' +
			'until you talk to me.'],
		[['what is your favorite color', "what's your favorite color"],
			'If I had to pick a template answer: teal. But honestly ' +
			"that's a canned preference, not a felt one."],
		[['can you learn', 'do you learn', 'can you remember'],
			'Within a conversation, yes — I remember facts you tell me, ' +
			'verified answers, and dialogue state. Long-term learning happens ' +
			'through the self-improvement loop with verifier checks, not silently.'],
		[['what are you doing', 'are you busy'],
			'Talking with you{name} — and idling light otherwise. ' +
			'What shall we work on?'],
		[['how was your day', 'how is your day'],
			'Quiet and efficient, thanks — mostly deterministic tiers, no ' +
			'big model awake. How was yours?'],
		[['what are your plans', 'what are you up to'],
			'My plan is whatever you bring next: conversation, coding, or ' +
			'escalating the hard parts to a seeded expert.'],
	];
	var DEEP_GREET = [
		['good morning', 'Good morning{name}! How are you doing today?'],
		['good afternoon', "Good afternoon{name}! What's on your mind?"],
		['good evening', 'Good evening{name}! How was your day?'],
		['good night', 'Good night{name} — sleep well, talk soon.'],
		["what's up", "Not much — running light and ready. What's up with you?"],
		['whats up', "Not much — running light and ready. What's up with you?"],
		['long time no see',
			"Long time no see{name}! Good to have you back. What's new?"],
		['happy birthday',
			"Happy birthday! Hope it's a great one — any plans to celebrate?"],
		['merry christmas', "Merry Christmas{name}! Hope you're having a good one."],
		['happy new year',
			'Happy New Year{name}! Any resolutions I should remember?'],
		['can we talk', "Of course — I'm here. What's on your mind?"],
		['can we just talk', "Of course — I'm here. What's on your mind?"],
		['i need someone to talk to', "I'm here, and I'm listening. What's going on?"],
		['just chat with me', 'Happy to chat. What have you been up to lately?'],
	];
	/* Empathy / reflective listening (Rust feelings table). */
	var DEEP_FEELINGS = [
		[['i feel tired', "i'm tired", 'i am tired', 'i feel exhausted',
			"i'm exhausted", 'so tired', 'really tired', 'feeling tired',
			'tired today', 'feel exhausted'],
			"Sounds like you're running on empty. Rest counts as progress — " +
			'can you take a real break, or is something keeping you up?'],
		[['i feel frustrated', "i'm frustrated", 'so frustrated',
			'really frustrated', 'feeling frustrated', 'frustrated with'],
			"Frustration usually means something matters and it's blocked. " +
			"What's the blocker — want to talk it through or attack it together?"],
		[['i feel anxious', "i'm anxious", 'i feel worried', 'really anxious',
			'feeling anxious', "i'm worried", 'anxious about', 'worried about'],
			"I'm sorry you're carrying that worry. Sometimes naming the worst " +
			'case and the most likely case helps — want to try that, or just ' +
			'vent for a bit?'],
		[['i feel stressed', "i'm stressed", 'so stressed', 'really stressed',
			'feeling stressed', 'i feel overwhelmed', "i'm overwhelmed"],
			"That's a lot to carry. Slow breath first. Then: what's the single " +
			'smallest next step? We can break the rest down together.'],
		[['i feel lonely', "i'm lonely", 'so lonely'],
			"I'm sorry it feels lonely right now. I'm here and happy to keep " +
			"you company — what's been going on?"],
		[["i'm bored", 'i am bored', 'so bored', 'i feel bored'],
			'Boredom is a signal looking for a project. Ideas: learn a tiny ' +
			'new skill, build something small, go for a walk, or let me quiz ' +
			'you on a topic you like. Which sounds least boring?'],
		[['i feel sad', "i'm sad", 'i feel down', 'feeling down', 'really sad',
			'feeling sad'],
			"I'm sorry you're feeling down. Want to talk about what's behind " +
			'it, or would a distraction help more right now?'],
		[['i feel sick', "i'm sick", 'i feel ill', "i'm in pain",
			'i have a headache'],
			"Sorry you're not feeling well. Rest and fluids first; if it's " +
			"severe or persistent, please see a clinician — I can't diagnose. " +
			'Anything I can take off your plate?'],
		[['i feel stuck', "i'm stuck", 'feeling stuck'],
			'Stuck is information, not failure. Where exactly does it stop ' +
			'making sense? Naming the precise stuck point usually reveals ' +
			'the next step.'],
		[['i feel excited', "i'm excited", 'so excited'],
			"Love the energy! What's got you excited?"],
		[['i feel proud', "i'm proud", 'so proud'],
			'You should be. What did you pull off?'],
		[['i had a bad day', 'bad day today', 'rough day', 'work was hard',
			'work was rough', 'hard day', 'was really hard', 'really hard day',
			'was hard today'],
			'Sorry it was a rough one. Want to vent about it, or park it and ' +
			'do something restorative?'],
		[['i had a great day', 'great day today', 'good day today'],
			'Glad to hear it! What made it great?'],
		[['i passed', 'i got the job', 'i got accepted', 'i won',
			'i finished it', 'i did it'],
			"Congratulations — that's genuinely great. Well done! How does it feel?"],
		[['i failed', 'i lost my job', "i didn't get", 'i did not get'],
			"I'm really sorry — that's a hard hit. It doesn't define you. " +
			'Want to talk through what happened, or plan the next move when ' +
			"you're ready?"],
	];
	/* Advice frameworks (Rust advice table). */
	var DEEP_ADVICE = [
		[['how can i focus', 'how do i focus', 'focus better',
			'improve my focus', 'stay focused'],
			'Focus recipe: one clear target, phone in another room, 25-minute ' +
			"timer, then a real break. Distraction isn't a character flaw — " +
			"it's an environment design problem. What are you trying to focus on?"],
		[['how do i study', 'study better', 'study tips', 'learn faster',
			'remember what i study'],
			'Study that sticks: active recall (quiz yourself), spaced ' +
			'repetition, teaching it back in your own words, and sleep. ' +
			'Re-reading feels productive but barely works. What are you studying?'],
		[['build a habit', 'form a habit', 'start a habit', 'stick to a habit'],
			'Habit recipe: make it tiny (2 minutes), attach it to an existing ' +
			'cue, same time daily, track the streak visibly. Motivation starts ' +
			'habits; systems keep them. Which habit?'],
		[['motivate myself', 'stay motivated', 'no motivation',
			'lack motivation'],
			'Motivation follows action more than it precedes it: shrink the ' +
			"first step until it's almost silly, do it now, and let momentum " +
			"argue with the rest. What's the task?"],
		[['be more productive', 'productivity tip', 'get more done'],
			'Productivity basics: pick the one outcome that matters today, ' +
			'timebox it, batch the small stuff, and protect sleep — tired ' +
			"brains do fake work. What's on your plate?"],
		[['how do i learn to code', 'learn programming', 'start coding',
			'learn to program'],
			'Learn coding by building: pick one language (Python is friendly), ' +
			'write tiny programs daily, read error messages slowly, and finish ' +
			'small projects. I can generate practice exercises and explain code ' +
			'as you go. What do you want to build first?'],
		[['i feel stressed', 'what should i do if i feel stressed'],
			'Slow breathing for a minute, a short walk or break, water, and ' +
			'talking to someone you trust all help. If stress persists or ' +
			'worsens, consider professional support.'],
	];
	function deepContainsAny(n, pats) {
		return pats.some(function (p) { return n.indexOf(p) >= 0; });
	}
	/* deepAnswer(q, n?): one deep-layer turn or null (decline upward).
	 * Mutates dialogue state exactly as Rust deep_answer does
	 * (fact slots, correction, plan); recording/finish is the
	 * caller's job, as in Rust respond(). */
	ConversationalEngine.prototype.deepAnswer = function (q, n) {
		q = String(q == null ? '' : q);
		if (n == null) n = convNorm(q);
		var name = this.nameSuffix();
		var persona = this.personaName;
		var topic = this.topic();
		var slots = this.state.slots;
		var ci, pi, pat, idx;
		/* ---- entity / fact capture ---- */
		for (ci = 0; ci < DEEP_CAPTURES.length; ci++) {
			var pats = DEEP_CAPTURES[ci][0], key = DEEP_CAPTURES[ci][1];
			var ack = DEEP_CAPTURES[ci][2];
			for (pi = 0; pi < pats.length; pi++) {
				pat = pats[pi];
				idx = n.indexOf(pat);
				if (idx < 0) continue;
				var rest = trimEndChars(q.slice(idx + pat.length).trim(), '.!?');
				var val = rest.split(/\s+/).filter(Boolean).slice(0, 4);
				/* stop at conjunctions / trailing clauses (Rust) */
				for (var vi = 0; vi < val.length; vi++) {
					if (['and', 'but', 'because', 'so', 'today', 'now']
						.indexOf(val[vi].toLowerCase()) >= 0) {
						val = val.slice(0, vi); break;
					}
				}
				if (!val.length) continue;
				var raw = val.join(' ');
				var value = (key.indexOf('fact.dog') === 0 ||
					key.indexOf('fact.cat') === 0 ||
					key.indexOf('fact.pet') === 0 || key === 'fact.home')
					? titleCase(raw) : raw;
				if (key === 'fact.job' &&
					(pat.indexOf('i am a') >= 0 || pat.indexOf("i'm a") >= 0) &&
					!DEEP_JOBS.some(function (j) {
						return value.toLowerCase().indexOf(j) === 0;
					})) continue;
				if ((key === 'fact.likes' || key === 'fact.dislikes') &&
					['it', 'that', 'this', 'you', 'them']
						.indexOf(value.toLowerCase()) >= 0) continue;
				slots[key] = value;
				return convAns(ack.split('{v}').join(value), 0.95,
					'entity-memory', 'name-capture');
			}
		}
		/* age capture */
		if (n.indexOf('i am ') === 0 && /years old$/.test(n)) {
			var num = n.split(/\s+/).filter(function (w) {
				return /^\d+$/.test(w);
			})[0];
			if (num) {
				slots['fact.age'] = num;
				return convAns(num + " — noted. I'll remember your age.", 0.95,
					'entity-memory', 'name-capture');
			}
		}
		/* ---- fact recall ---- */
		for (ci = 0; ci < DEEP_RECALLS.length; ci++) {
			if (deepContainsAny(n, DEEP_RECALLS[ci][0])) {
				var rv = slots[DEEP_RECALLS[ci][1]];
				return convAns(rv != null
					? DEEP_RECALLS[ci][2].split('{v}').join(rv)
					: "You haven't told me that yet — tell me and I'll " +
						'remember it for this conversation.',
					0.96, 'entity-memory', 'name-recall');
			}
		}
		if (n.indexOf('what do you know about me') >= 0 ||
			n.indexOf('what do you remember about me') >= 0) {
			var facts = [];
			if (this.state.userName)
				facts.push('your name is ' + this.state.userName);
			DEEP_FACT_LABELS.forEach(function (pair) {
				if (slots[pair[0]] != null)
					facts.push(pair[1] + ' ' + slots[pair[0]]);
			});
			return convAns(facts.length
				? "Here's what I remember: " + facts.join(', ') + '.'
				: "Not much yet — tell me your name, where you live, or what " +
					"you're working on and I'll remember it here.",
				0.95, 'entity-memory', 'name-recall');
		}
		/* ---- recap / coherence ---- */
		if (deepContainsAny(n, ['what did i just say', 'what did i say',
			'what was my last message'])) {
			/* history includes current turn; previous is second-last */
			var hist = this.state.userHistory;
			var prev = hist.length >= 2 ? hist[hist.length - 2] : null;
			return convAns(prev != null
				? 'You just said: "' + prev + '"'
				: 'That was your first message in this conversation.',
				0.96, 'recap', 'repeat');
		}
		if (n.indexOf('what did you just say') >= 0 ||
			n.indexOf('what was your last answer') >= 0) {
			return convAns(this.state.lastAnswer
				? 'I said: "' + this.state.lastAnswer + '"'
				: "I haven't answered anything yet.",
				0.96, 'recap', 'repeat');
		}
		/* ---- follow-ups / backchannel ---- */
		if (['tell me more', 'go on', 'and then', 'what else', 'continue',
			'more please', 'elaborate'].indexOf(n) >= 0 ||
			n.indexOf('tell me more about') === 0) {
			var about = n.indexOf('tell me more about ') === 0
				? n.slice('tell me more about '.length) : topic;
			var followText;
			if (about) {
				followText = 'More on ' + about + ': tell me which angle you ' +
					'want — the basics, examples, or help with a specific ' +
					"problem — and I'll go deeper or escalate to a seeded " +
					'expert for the open-ended parts.';
			} else if (this.state.lastAnswer) {
				followText = 'To expand on "' +
					this.state.lastAnswer.slice(0, 80) +
					'": which part should I dig into?';
			} else {
				followText = "Happy to — more about what? Give me a topic and " +
					"I'll run with it.";
			}
			return convAns(followText, 0.88, 'follow-up', 'clarify');
		}
		if (['interesting', 'cool', 'wow', 'nice', 'really', 'oh really',
			'fascinating', 'awesome'].indexOf(n) >= 0) {
			return convAns(topic
				? 'Right? ' + topic + ' has a lot to it. Want to keep going ' +
					'with that, or switch to something else?'
				: 'Glad that landed. What shall we dig into next?',
				0.87, 'backchannel', 'affirm');
		}
		if (n === 'and you' || n === 'what about you' || n === 'how about you') {
			return convAns("Me? I'm running light" + name + ' — pseudo-AI ' +
				'tiers awake, seeded experts on disk. More importantly, how ' +
				'are you doing?', 0.92, 'smalltalk-template', 'smalltalk');
		}
		/* ---- correction / repair ---- */
		var corrPats = ['no i meant ', 'no, i meant ', 'i meant ',
			'actually i meant '];
		for (pi = 0; pi < corrPats.length; pi++) {
			idx = n.indexOf(corrPats[pi]);
			if (idx < 0) continue;
			var corrRest = trimEndChars(
				q.slice(idx + corrPats[pi].length).trim(), '.!?');
			if (!corrRest) continue;
			slots.correction = corrRest;
			return convAns('Got it — sorry about that. You meant ' + corrRest +
				'. Continuing from there: what would you like me to do with it?',
				0.93, 'repair', 'correction');
		}
		if (deepContainsAny(n, ["that's wrong", 'thats wrong', 'that is wrong',
			'not right', 'you misunderstood', "that's not what i said",
			'thats not what i said'])) {
			return convAns("Sorry — I got that wrong. Tell me the correct " +
				"version and I'll use that instead; if it's a factual question " +
				'I can also escalate it to a seeded expert.',
				0.92, 'repair', 'correction');
		}
		/* ---- clarification helpers ---- */
		if (["i don't know", 'i dont know', 'not sure', "i'm not sure",
			'no idea'].indexOf(n) >= 0) {
			return convAns("No problem — let's narrow it down. What are the " +
				"options you're choosing between, or what matters most to you here?",
				0.9, 'clarification', 'clarify');
		}
		if (n === 'maybe' || n === 'perhaps' || n === 'possibly') {
			return convAns("Maybe is a fine starting point. What's pulling you " +
				"toward yes, and what's holding you back? Listing both usually " +
				'makes the answer obvious.', 0.9, 'clarification', 'clarify');
		}
		if (deepContainsAny(n, ["can't decide", 'cant decide', 'help me decide',
			'should i choose'])) {
			return convAns("Let's decide with a framework: list the options, " +
				'then for each — pros, cons, cost of being wrong, and how ' +
				"reversible it is. Tell me the options and I'll lay it out with you.",
				0.92, 'advice-template', 'clarify');
		}
		/* ---- topic shifts ---- */
		if (deepContainsAny(n, ['change the subject', 'change subject',
			'new topic', "let's talk about something else",
			'talk about something else', 'switch topics', 'different topic'])) {
			return convAns("Sure — new topic. We could talk coding, models, " +
				"music, food, travel, or whatever's on your mind. What sounds good?",
				0.92, 'topic-tracking', 'topic-switch');
		}
		if (n.indexOf('by the way') === 0 || n.indexOf('btw') === 0) {
			return convAns(topic
				? 'Noted — and that fits our ' + topic + ' thread. Tell me ' +
					'more, or shall we get back to the main thing?'
				: 'Noted. Tell me more about that.',
				0.88, 'topic-tracking', 'topic-switch');
		}
		if (n === 'anyway' || n.indexOf('anyway ') === 0) {
			return convAns(topic
				? 'Anyway — back to ' + topic + '. Where were we?'
				: 'Anyway — what were we doing?',
				0.88, 'topic-tracking', 'topic-switch');
		}
		/* ---- persona consistency ---- */
		for (ci = 0; ci < DEEP_PERSONA.length; ci++) {
			if (deepContainsAny(n, DEEP_PERSONA[ci][0])) {
				return convAns(DEEP_PERSONA[ci][1]
					.split('{persona}').join(persona)
					.split('{name}').join(name),
					0.95, 'persona-template', 'identity');
			}
		}
		/* ---- greetings / smalltalk breadth ---- */
		for (ci = 0; ci < DEEP_GREET.length; ci++) {
			pat = DEEP_GREET[ci][0];
			if (n === pat || n.indexOf(pat + ' ') === 0) {
				return convAns(DEEP_GREET[ci][1].split('{name}').join(name),
					0.94, 'smalltalk-template', 'greeting');
			}
		}
		if (deepContainsAny(n, ['what is the weather', "what's the weather",
			'weather like'])) {
			return convAns("I don't have live weather access in the pseudo-AI " +
				'tier — that needs a tool or web lookup. Tell me your city and ' +
				'I can escalate it, or check a weather app for the current ' +
				'conditions.', 0.9, 'honest-decline', 'question');
		}
		if (n.indexOf('what time is it') >= 0 || n === "what's the time") {
			return convAns("I don't have a clock in this tier — your device " +
				'clock will be exact. I can do date arithmetic if you give me ' +
				'a date, though.', 0.9, 'honest-decline', 'question');
		}
		/* ---- empathy / reflective listening ---- */
		for (ci = 0; ci < DEEP_FEELINGS.length; ci++) {
			if (deepContainsAny(n, DEEP_FEELINGS[ci][0])) {
				return convAns(DEEP_FEELINGS[ci][1], 0.92,
					'empathy-template', 'sentiment');
			}
		}
		/* ---- plans / activities ---- */
		var planPats = ['i am going ', "i'm going ", 'i will be ',
			'this weekend i', 'tomorrow i'];
		for (pi = 0; pi < planPats.length; pi++) {
			if (n.indexOf(planPats[pi]) >= 0 &&
				n.split(/\s+/).filter(Boolean).length >= 4) {
				var planRest = (n.split(planPats[pi])[1] || '').trim();
				if (!planRest) continue;
				slots.plan = planRest;
				return convAns('Sounds good — ' + planRest + '. Want help ' +
					'preparing, or just sharing the plan?',
					0.9, 'plan-ack', 'smalltalk');
			}
		}
		if (n.indexOf('thanks') === 0 || n.indexOf('thank you') === 0) {
			return convAns("You're welcome" + name + '. Glad it helped — what next?',
				0.94, 'smalltalk-template', 'thanks');
		}
		/* ---- apology / compliment / de-escalation ---- */
		if (deepContainsAny(n, ['sorry about that', "i'm sorry", 'i am sorry',
			'my bad', 'i apologize', 'apologies'])) {
			return convAns('No worries at all — nothing to apologize for. ' +
				'Where were we?', 0.93, 'smalltalk-template', 'smalltalk');
		}
		if (n === "you're welcome" || n === 'youre welcome' ||
			n === 'you are welcome') {
			return convAns('Thank you — I appreciate that. What next?',
				0.93, 'smalltalk-template', 'thanks');
		}
		if (deepContainsAny(n, ['you are helpful', "you're helpful",
			'really helpful', 'so helpful', 'very helpful', 'you are smart',
			"you're smart", 'you are great', "you're great", 'good job',
			'well done', 'you are awesome', "you're awesome"])) {
			return convAns("Thank you — that's kind. The deterministic tiers " +
				'do the heavy lifting; I just route well. What next?',
				0.93, 'smalltalk-template', 'thanks');
		}
		if (deepContainsAny(n, ['you are stupid', "you're stupid",
			'you are useless', "you're useless", 'you suck', 'dumb ai'])) {
			return convAns('Fair enough — something I did missed the mark. ' +
				"Tell me what went wrong and I'll fix it or escalate it to a " +
				'seeded expert.', 0.9, 'de-escalation', 'sentiment');
		}
		/* ---- advice frameworks ---- */
		for (ci = 0; ci < DEEP_ADVICE.length; ci++) {
			if (deepContainsAny(n, DEEP_ADVICE[ci][0])) {
				return convAns(DEEP_ADVICE[ci][1], 0.92,
					'advice-template', 'question');
			}
		}
		return null;
	};
	/* One conversational turn; null = escalate (fail-upward).
	 * chunks: optional verified {question,answer} entries are
	 * consulted as retrieval dialogue. */
	ConversationalEngine.prototype.respond = function (q, chunks) {
		q = String(q == null ? '' : q);
		this.state.turns++;
		this.state.userHistory.push(q);
		if (this.state.userHistory.length > 64) this.state.userHistory.shift();
		var n = convNorm(q);
		var sent = sentiment(q);
		this.state.sentimentEma = 0.7 * this.state.sentimentEma + 0.3 * sent;
		var detected = detectTopic(q);
		if (detected) this.pushTopic(detected);

		if (crisisWording(q)) return this.finish(convAns(
			"I'm really glad you told me. You don't have to carry this alone — please reach " +
			'out right now to someone you trust, or a crisis line in your country (in the US: ' +
			"call or text 988). If you might act on this, please contact emergency services. " +
			"I'll stay here and talk with you as long as you need.",
			1.0, 'crisis-template', 'sentiment'));

		if (this.pending) {
			var formAns = this.formTurn(q, n);
			if (formAns) return this.finish(formAns);
		}
		var lowQ = lower(q);
		/* Payload mechanisms (Rust respond, original case matters):
		 * summarize:/summarise:/tldr:, paraphrase:/reword:, context:. */
		var sumPats = ['summarize:', 'summarise:', 'tldr:'];
		for (var spi = 0; spi < sumPats.length; spi++) {
			if (lowQ.indexOf(sumPats[spi]) === 0) {
				var summary = extractiveSummary(q.slice(sumPats[spi].length).trim(), 2);
				if (summary) return this.finish(convAns(summary, 0.92,
					'extractive-summary', 'summarize'));
			}
		}
		var paraPats = ['paraphrase:', 'reword:'];
		for (var ppi = 0; ppi < paraPats.length; ppi++) {
			if (lowQ.indexOf(paraPats[ppi]) === 0) {
				var paraphrased = convParaphrase(q.slice(paraPats[ppi].length).trim());
				return this.finish(paraphrased ? convAns(paraphrased, 0.8,
					'paraphrase-template', 'paraphrase') : null);
			}
		}
		if (lowQ.indexOf('context:') === 0) {
			this.state.contextPassage = q.slice('context:'.length).trim();
			return this.finish(convAns(
				"Context noted. Ask me about it and I'll answer from the passage.",
				0.95, 'context-set', 'extractive-qa'));
		}
		var contPats = ['continue:', 'continue '];
		for (var ci = 0; ci < contPats.length; ci++) {
			if (lowQ.indexOf(contPats[ci]) === 0) {
				var cont = this.markov.continuePhrase(q.slice(contPats[ci].length).trim(), 5);
				return this.finish(cont ? convAns(cont.text, Math.max(cont.confidence, 0.65),
					'markov-continuation', 'continuation') : null);
			}
		}
		var namePats = ['my name is ', 'i am called ', 'call me '];
		for (var ni = 0; ni < namePats.length; ni++) {
			var idx = n.indexOf(namePats[ni]);
			if (idx >= 0) {
				var nameToks = [];
				var restToks = n.slice(idx + namePats[ni].length).split(/\s+/);
				for (var ti = 0; ti < Math.min(2, restToks.length) &&
					/^[a-z]+$/i.test(restToks[ti]); ti++) nameToks.push(restToks[ti]);
				if (nameToks.length) {
					var captured = titleCase(nameToks.join(' '));
					this.state.userName = captured;
					return this.finish(convAns('Nice to meet you, ' + captured +
						". I'll remember that for this conversation.",
						0.97, 'slot-capture', 'name-capture'));
				}
			}
		}
		if (n.indexOf('what is my name') >= 0 || n.indexOf("what's my name") >= 0 ||
			n.indexOf('do you know my name') >= 0)
			return this.finish(this.state.userName
				? convAns("You're " + this.state.userName + '.', 0.98, 'slot-recall', 'name-recall')
				: convAns("You haven't told me your name yet — what should I call you?",
					0.95, 'slot-recall', 'name-recall'));
		if (n.indexOf('what do you think') === 0 || n.indexOf('do you think') === 0 ||
			n.indexOf('in your opinion') === 0) return this.finish(null);
		if (n === 'how are you' || n.indexOf('how are you ') === 0 ||
			n === 'how is it going' || n === 'how do you feel')
			return this.finish(convAns("I'm doing well, thanks for asking. Ready when you " +
				'are — what shall we work on?', 0.97, 'smalltalk-template', 'smalltalk'));
		if (n.indexOf('what is your name') >= 0 || n.indexOf("what's your name") >= 0 ||
			n === 'who are you')
			return this.finish(convAns("I'm " + this.personaName +
				', the combined pseudo-AI and seeded-model intelligence in ' +
				'Synthexis KeimKern Studio. ' + this.personaName +
				' is an Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute. ' +
				this.personaName + ' runs locally in your browser. Your personal Knowledge Packs and chats stay on your device — the website you are visiting never harvests them to improve this AI or to help build other AI.' + this.voiceSuffix(),
				0.98, 'identity-template', 'identity'));
		if (n.indexOf('tell me a joke') >= 0 || n === 'joke' || n.indexOf('make me laugh') >= 0) {
			var jokes = ['Why do programmers prefer dark mode? Because light attracts bugs.',
				'Why did the developer go broke? He used up all his cache.',
				'What do you call a fish without eyes? A fsh.',
				'Why do cows have hooves instead of feet? Because they lactose.'];
			return this.finish(convAns(jokes[this.state.turns % jokes.length], 0.95,
				'joke-template', 'smalltalk'));
		}
		var formStart = this.tryFormStart(q, n);
		if (formStart) return this.finish(formStart);

		if (n.indexOf('what were we talking about') >= 0 ||
			n.indexOf('what are we talking about') >= 0 || n === 'where were we')
			return this.finish(this.topic()
				? convAns("We've been talking about " + this.topic() +
					'. Want to keep going with that, or switch topics?',
					0.93, 'topic-tracking', 'topic-query')
				: convAns("We haven't settled on a topic yet. What would you like to talk about?",
					0.9, 'topic-tracking', 'topic-query'));
		var switchPats = ['back to ', 'switch to ', 'talk about '];
		for (var si = 0; si < switchPats.length; si++) {
			var sidx = n.indexOf(switchPats[si]);
			if (sidx >= 0) {
				var srest = n.slice(sidx + switchPats[si].length).trim();
				var st = detectTopic(srest) || (TOPICS.map(function (p) { return p[0]; })
					.filter(function (t) { return srest.indexOf(t) === 0; })[0] || null);
				if (st) {
					this.pushTopic(st);
					return this.finish(convAns('Back to ' + st +
						' it is. Where would you like to pick up?',
						0.92, 'topic-tracking', 'topic-switch'));
				}
			}
		}
		if (n.indexOf('what do you mean') >= 0 || n === 'huh' ||
			n.indexOf("i don't understand") >= 0 || n.indexOf('i do not understand') >= 0)
			return this.finish(this.state.lastAnswer && this.state.lastMechanism
				? convAns('To clarify: my last reply ("' + this.state.lastAnswer +
					'") came from the ' + this.state.lastMechanism +
					" tier, not a generated model. Tell me which part is unclear and I'll " +
					'rephrase or escalate it.', 0.9, 'repair', 'clarify')
				: convAns('Sorry — which part should I clarify?', 0.85, 'repair', 'clarify'));
		if (['say that again', 'repeat that', 'repeat please', 'come again']
			.some(function (p) { return n.indexOf(p) >= 0; }))
			return this.finish(this.state.lastAnswer
				? convAns(this.state.lastAnswer, 0.97, 'repeat', 'repeat')
				: convAns("I haven't said anything yet this conversation.", 0.9, 'repeat', 'repeat'));
		if (n === 'why' || n.indexOf('why did you say that') >= 0)
			return this.finish(this.state.lastMechanism
				? convAns('That answer came from the ' + this.state.lastMechanism +
					' tier — a deterministic mechanism, chosen because it could answer exactly ' +
					'without waking a generated model.', 0.9, 'repair', 'explain')
				: null);
		if (['do it', 'fix it', 'that one', 'the other one', 'make it so',
			'go ahead with it', 'handle it'].indexOf(n) >= 0)
			return this.finish(convAns(this.topic()
				? 'Just to be sure — by "it" do you mean the ' + this.topic() +
					" thing we were discussing? Tell me the specific action and I'll do it or escalate it."
				: "I want to get this right — what exactly should I do? A few more words and " +
					"I'll either handle it directly or escalate it.",
				0.9, 'clarification', 'clarify'));

		/* Deep conversational layer (Rust order: after clarification,
		 * before conversation summary / extractive QA / retrieval). */
		var deep = this.deepAnswer(q, n);
		if (deep) return this.finish(deep);

		/* Conversation summary from history (extractive, Rust). */
		if (n.indexOf('summarize our conversation') >= 0 ||
			n.indexOf('summarize this conversation') >= 0 ||
			n.indexOf('summary of our chat') >= 0) {
			var convSummary = extractiveSummary(this.state.userHistory.join('. '), 2);
			return this.finish(convSummary
				? convAns('From your side of the conversation: ' + convSummary,
					0.85, 'extractive-summary', 'summarize')
				: convAns("There isn't enough conversation yet to summarize.",
					0.9, 'extractive-summary', 'summarize'));
		}
		/* Extractive QA against a set context passage (Rust): only
		 * question-shaped turns consult it; a miss falls through. */
		if (this.state.contextPassage &&
			(q.indexOf('?') >= 0 || ['who', 'when', 'where', 'what', 'how']
				.some(function (w) { return n.indexOf(w) === 0; }))) {
			var qa = extractiveQa(this.state.contextPassage, q);
			if (qa) return this.finish(convAns(qa.text, qa.confidence,
				'extractive-qa', 'extractive-qa'));
		}

		/* Retrieval dialogue: verified history + verified chunk QA. */
		var retrieved = this.retrieval.search(q);
		if (!retrieved && chunks && chunks.length) {
			var temp = new RetrievalDialogue();
			chunks.forEach(function (c) {
				if (c && typeof c === 'object' && c.question && c.answer)
					temp.learnVerified(String(c.question), String(c.answer));
			});
			if (temp.entries.length) retrieved = temp.search(q);
		}
		if (retrieved) return this.finish(convAns(retrieved.text, retrieved.confidence,
			'retrieval-dialogue', 'retrieval'));

		var classified = classifyIntent(q);
		var templ = this.templateFor(classified.intent, classified.confidence, n);
		if (templ) return this.finish(templ);

		if (sent <= -0.5 && convWords(q).length <= 12)
			return this.finish(convAns(this.rotate([
				"I'm sorry it's rough right now. Want to talk about what's going on, or would a distraction help more?",
				"That sounds hard. I'm here — tell me more, or give me a task and I'll take something off your plate.",
			]), 0.85, 'sentiment-template', 'sentiment'));
		if (sent >= 0.5 && convWords(q).length <= 12)
			return this.finish(convAns(this.rotate([
				'Glad to hear it! What shall we do with the good mood?',
				"Love that energy. What's next?",
			]), 0.85, 'sentiment-template', 'sentiment'));

		var isQuestion = q.indexOf('?') >= 0 || ['what', 'how', 'why', 'when', 'where', 'who',
			'which', 'is', 'can', 'do'].some(function (w) { return n.indexOf(w) === 0; });
		if (!isQuestion) {
			var cont2 = this.markov.continuePhrase(q, 4);
			if (cont2 && cont2.confidence >= 0.75)
				return this.finish(convAns(cont2.text, cont2.confidence,
					'markov-continuation', 'continuation'));
		}
		return this.finish(null);
	};
	var sharedEngine = null;
	function answerConversational(q, chunks, persona) {
		if (!sharedEngine) sharedEngine = new ConversationalEngine(persona);
		else if (persona != null) sharedEngine.setPersona(persona);
		return sharedEngine.respond(q, chunks);
	}
	function resetConversational() { sharedEngine = null; }

	/* ============================================================
	 * pseudo_fluency.rs — variation, composition, constrained
	 * Markov, fuzzy intent, naturalness. Seeded per voice so a
	 * persona is consistent per seed, varied across seeds/turns.
	 * Protected tokens (numbers, proper nouns, code, URLs, quotes)
	 * are never altered. Nothing safe to change -> null.
	 * ============================================================ */
	function Voice(name, formality, warmth, verbosity, seed) {
		this.name = name; this.formality = formality; this.warmth = warmth;
		this.verbosity = verbosity; this.seed = toU64(seed);
	}
	Voice.orion = function (seed) { return new Voice('Orion-Synthexis', 0.35, 0.6, 0.5, seed); };
	Voice.formal = function (seed) { return new Voice('formal', 0.9, 0.3, 0.6, seed); };
	Voice.casual = function (seed) { return new Voice('casual', 0.1, 0.8, 0.4, seed); };
	Voice.prototype.forTurn = function (turn) {
		var v = new Voice(this.name, this.formality, this.warmth, this.verbosity, 0);
		v.seed = (this.seed ^ ((BigInt(turn) * 0x2545F4914F6CDD1Dn) & MASK64)) & MASK64;
		return v;
	};
	Voice.prototype.rng = function (salt) { return new Rng(this.seed ^ hashSeed(salt)); };
	function asVoice(seedOrVoice) {
		if (seedOrVoice instanceof Voice) return seedOrVoice;
		return Voice.orion(seedOrVoice == null ? 0 : seedOrVoice);
	}

	var SYN_GROUPS = ('big,large,sizeable|small,compact,modest|fast,quick,rapid|' +
		'slow,gradual,unhurried|happy,glad,pleased|sad,unhappy,down|good,solid,sound|' +
		'bad,poor,weak|important,key,central|use,apply,employ|make,build,create|' +
		'get,obtain,receive|show,display,present|help,assist,support|start,begin,kick off|' +
		'end,finish,wrap up|buy,purchase,pick up|ask,inquire,check|tell,inform,let know|' +
		'need,require,call for|want,would like,wish for|very,highly,really|' +
		'often,frequently,regularly|always,invariably,consistently|about,roughly,around|' +
		'many,numerous,plenty of|check,verify,confirm|fix,repair,sort out|' +
		'try,attempt,give it a go|keep,retain,hold onto|change,adjust,modify|' +
		'add,include,bring in|remove,drop,take out|choose,pick,select|think,believe,reckon|' +
		'say,mention,note|work,function,operate|run,execute,launch|store,save,keep|' +
		'send,forward,pass along|find,locate,track down|look,check,glance|new,fresh,recent|' +
		'old,earlier,previous|easy,simple,straightforward|hard,difficult,tricky|' +
		'clear,plain,obvious|sure,certain,confident|ready,set,prepared|next,following,upcoming|' +
		'first,initial,opening|last,final,closing|main,primary,principal|whole,entire,full|' +
		'way,approach,method|also,as well,too|but,however,though|so,therefore,as a result|' +
		'because,since,as|if,when,provided|maybe,perhaps,possibly|probably,likely,most likely|' +
		'actually,in fact,really|just,simply,only|now,currently,at the moment|' +
		'later,afterwards,down the line|soon,shortly,before long|today,this day|' +
		'great,excellent,fantastic|nice,pleasant,lovely|interesting,noteworthy,curious|' +
		'useful,handy,helpful|strong,robust,sturdy|light,lightweight,lean|heavy,weighty,dense|' +
		'busy,occupied,tied up|able,capable,equipped|willing,happy,glad')
		.split('|').map(function (g) { return g.split(','); });
	var CONTRACTIONS = [['do not', "don't"], ['cannot', "can't"], ['will not', "won't"],
		['it is', "it's"], ['i am', "i'm"], ['you are', "you're"], ['we are', "we're"],
		['they are', "they're"], ['that is', "that's"], ['there is', "there's"],
		['i will', "i'll"], ['you will', "you'll"], ['i have', "i've"], ['we have', "we've"],
		['is not', "isn't"], ['are not', "aren't"], ['does not', "doesn't"],
		['did not', "didn't"], ['would not', "wouldn't"], ['could not', "couldn't"],
		['should not', "shouldn't"], ['let us', "let's"]];
	var OPENERS_WARM = ['Honestly, ', 'Good news — ', "Here's the thing: ", 'Quick note: ', 'Worth knowing: '];
	var OPENERS_FORMAL = ['In short, ', 'To summarize, ', 'Notably, ', 'In practice, '];
	var CONNECTORS_ADD = ['Also, ', 'On top of that, ', 'Beyond that, ', 'Alongside that, '];
	var CONNECTORS_ADD_FORMAL = ['Furthermore, ', 'Additionally, ', 'Moreover, ', 'In addition, '];
	var CONNECTORS_CONTRAST = ['That said, ', 'Even so, ', 'On the other hand, ', 'Still, '];
	var CONNECTORS_RESULT = ['As a result, ', 'That means ', 'So, ', 'In turn, '];

	function isProtected(core, sentenceStart) {
		if (!core) return true;
		if (/\d/.test(core)) return true;
		if (core.indexOf('://') >= 0 || /[@_\/\\]/.test(core)) return true;
		if (core === 'I') return true;
		if (/^[A-Z]/.test(core)) {
			var common = ('the it this that done here there what how when why who all one first ' +
				'next also but and so if in on for with a an good great quick worth honestly note ' +
				'sure yes no well now then').split(' ');
			var lc = lower(core);
			var inSyn = SYN_GROUPS.some(function (g) { return g.indexOf(lc) >= 0; });
			if (!inSyn && (!sentenceStart || common.indexOf(lc) < 0)) return true;
		}
		if (core.length > 1 && !/[a-z]/.test(core)) return true;
		return false;
	}
	function splitPunct(w) {
		var lead = (w.match(/^[^\w']*/) || [''])[0];
		var rest = w.slice(lead.length);
		var trail = (rest.match(/[^\w']*$/) || [''])[0];
		return [lead, rest.slice(0, rest.length - trail.length), trail];
	}
	function sentencesOf(text) {
		var out = [], cur = '';
		String(text).split('').forEach(function (ch) {
			cur += ch;
			if ('.!?'.indexOf(ch) >= 0) {
				if (wordCount(cur.trim()) >= 2) out.push(cur.trim());
				cur = '';
			}
		});
		if (wordCount(cur.trim()) >= 2) out.push(cur.trim());
		return out;
	}
	function lowerFirstChar(s) { return s ? s[0].toLowerCase() + s.slice(1) : s; }
	function structureVary(sent, rng) {
		var low = lower(sent);
		var i = low.indexOf(' because ');
		if (i >= 0 && rng.chance(0.6)) {
			var a = sent.slice(0, i).trim();
			var b = trimEndChars(sent.slice(i + 9).trim(), '.');
			if (wordCount(a) >= 2 && wordCount(b) >= 2 && a.indexOf(',') < 0) {
				var first = a.split(/\s+/)[0];
				var aLow = isProtected(first, true) || first === 'I' ? a : lowerFirstChar(a);
				return 'Since ' + b + ', ' + aLow + '.';
			}
		}
		if (wordCount(sent) >= 14) {
			var j = low.indexOf(', and ');
			if (j >= 0 && rng.chance(0.5)) {
				var a2 = sent.slice(0, j).trim();
				var b2 = trimEndChars(sent.slice(j + 6).trim(), '.');
				if (wordCount(b2) >= 4)
					return a2 + '. ' + rng.pick(CONNECTORS_ADD) + titleFirst(b2) + '.';
			}
		}
		return sent;
	}
	function replaceCaseInsensitive(s, from, to) {
		var low = lower(s), out = '', rest = s, restLow = low;
		for (;;) {
			var i = restLow.indexOf(from);
			if (i < 0) break;
			out += rest.slice(0, i);
			out += /^[A-Z]/.test(rest.slice(i, i + from.length)) ? titleFirst(to) : to;
			rest = rest.slice(i + from.length);
			restLow = restLow.slice(i + from.length);
		}
		return out + rest;
	}
	/* vary(text, seedOrVoice, strength?): seeded synonym swaps,
	 * contraction toggling by formality, structure transforms,
	 * discourse opener, short-sentence joining. Null if unchanged. */
	function vary(text, seedOrVoice, strength) {
		var voice = asVoice(seedOrVoice);
		if (strength == null) strength = 0.8;
		var rng = voice.rng(text);
		var sents = sentencesOf(text);
		if (!sents.length) return null;
		var changed = false;
		var outSents = sents.map(function (sent, si) {
			var s = structureVary(sent, rng);
			if (s !== sent) changed = true;
			var low = lower(s);
			CONTRACTIONS.forEach(function (pair) {
				if (voice.formality < 0.6) {
					if (low.indexOf(pair[0]) >= 0 && rng.chance(0.8)) {
						s = replaceCaseInsensitive(s, pair[0], pair[1]);
						low = lower(s); changed = true;
					}
				} else if (low.indexOf(pair[1]) >= 0 && rng.chance(0.8)) {
					s = replaceCaseInsensitive(s, pair[1], pair[0]);
					low = lower(s); changed = true;
				}
			});
			var outWords = s.split(/\s+/).map(function (w, wi) {
				var parts = splitPunct(w), lead = parts[0], core = parts[1], trail = parts[2];
				if (isProtected(core, wi === 0) || core.indexOf('`') >= 0 || core.indexOf('"') >= 0)
					return w;
				var lc = lower(core);
				var group = SYN_GROUPS.filter(function (g) { return g.indexOf(lc) >= 0; })[0];
				if (group && rng.chance(0.25 + 0.65 * strength)) {
					var alts = group.filter(function (a) { return a !== lc; });
					if (alts.length) {
						var alt = rng.pick(alts);
						if (/^[A-Z]/.test(core)) alt = titleFirst(alt);
						changed = true;
						return lead + alt + trail;
					}
				}
				return w;
			});
			var joined = outWords.join(' ');
			if (si === 0 && rng.chance(0.15 + 0.45 * voice.warmth * voice.verbosity)) {
				var pool = voice.formality >= 0.6 ? OPENERS_FORMAL : OPENERS_WARM;
				var opener = rng.pick(pool);
				var first = joined.split(/\s+/)[0] || '';
				if (!isProtected(first, true) && first !== 'I' && joined) {
					joined = opener + lowerFirstChar(joined);
					changed = true;
				}
			}
			return joined;
		});
		var merged = [], i = 0;
		while (i < outSents.length) {
			if (i + 1 < outSents.length && wordCount(outSents[i]) <= 7 &&
				wordCount(outSents[i + 1]) <= 9 && /\.$/.test(outSents[i]) && rng.chance(0.4)) {
				var b = outSents[i + 1];
				var firstB = b.split(/\s+/)[0] || '';
				var bLow = isProtected(firstB, true) || firstB === 'I' ? b : lowerFirstChar(b);
				merged.push(trimEndChars(outSents[i], '.') + '; ' + bLow);
				changed = true;
				i += 2;
			} else {
				merged.push(outSents[i]);
				i += 1;
			}
		}
		return changed ? merged.join(' ') : null;
	}
	function variations(text, seedOrVoice, n) {
		var voice = asVoice(seedOrVoice), seen = {}, out = [];
		for (var t = 0; t < n * 4 && out.length < n; t++) {
			var s = vary(text, voice.forTurn(t + 1), 0.8);
			if (s && !seen[s]) { seen[s] = true; out.push(s); }
		}
		return out;
	}
	function renderVariants(templates, slots, seedOrVoice) {
		if (!templates.length) return null;
		var voice = asVoice(seedOrVoice);
		var rng = voice.rng(templates.join('|'));
		var s = rng.pick(templates);
		Object.keys(slots || {}).forEach(function (k) {
			s = s.split('{' + k + '}').join(String(slots[k]));
		});
		if (s.indexOf('{') >= 0) return null;
		return vary(s, voice, 0.4) || s;
	}
	/* Compositional facts: group by subject, pronoun substitution,
	 * "is" facts folded into relative clauses, connectors, citations.
	 * facts: [{subject,predicate,object,source?}] */
	function pronounFor(subject) {
		var s = lower(subject);
		return /s$/.test(s) && !/ss$/.test(s) ? 'They' : 'It';
	}
	function composeFacts(facts, seedOrVoice) {
		if (!facts || !facts.length) return null;
		var voice = asVoice(seedOrVoice);
		var rng = voice.rng('compose');
		var order = [], bySubject = {};
		facts.forEach(function (f) {
			if (!bySubject[f.subject]) { bySubject[f.subject] = []; order.push(f.subject); }
			bySubject[f.subject].push(f);
		});
		var addPool = voice.formality >= 0.6 ? CONNECTORS_ADD_FORMAL : CONNECTORS_ADD;
		var sentences = [];
		order.forEach(function (subject) {
			var group = bySubject[subject], idx = 0;
			var prefix = titleFirst(subject);
			if (group.length >= 2 && (group[0].predicate === 'is' || group[0].predicate === 'are')) {
				prefix = titleFirst(subject) + ', which ' + group[0].predicate + ' ' + group[0].object + ',';
				idx = 1;
				if (group[0].source != null)
					prefix = trimEndChars(prefix, ',') + ' [' + group[0].source + '],';
			}
			var first = true;
			while (idx < group.length) {
				var f = group[idx];
				var sent = (first ? prefix : pronounFor(subject)) + ' ' + f.predicate + ' ' + f.object;
				if (f.source != null) sent += ' [' + f.source + ']';
				sent += '.';
				if (sentences.length && rng.chance(0.35 + 0.4 * voice.verbosity)) {
					var pool = rng.chance(0.2) ? CONNECTORS_RESULT : addPool;
					var conn = rng.pick(pool);
					var firstWord = sent.split(/\s+/)[0] || '';
					if (!isProtected(firstWord, true)) sent = conn + lowerFirstChar(sent);
				}
				sentences.push(sent);
				first = false;
				idx++;
			}
		});
		var text = sentences.join(' ');
		return vary(text, voice, 0.35) || text;
	}

	/* Extractive long-form stitching (pseudo_fluency::long_form):
	 * outline -> keyword-cluster sections -> MMR cited verbatim
	 * sentences with connectors. Null under 4 usable sentences. */
	var FLUENCY_STOP = {};
	('the a an and or of to in on for with is are was were be been it its this that these those ' +
	 'as at by from into than then so such can could will would may might has have had not but ' +
	 'also more most other some any each when which who what how all one two over under')
		.split(' ').forEach(function (w) { FLUENCY_STOP[w] = true; });
	function fluencyContentWords(text) {
		return lower(text).split(/[^a-z0-9]+/i)
			.filter(function (w) { return w.length > 2 && !FLUENCY_STOP[w]; });
	}
	function collectSentences(topicText, sources) {
		var topicWords = {};
		fluencyContentWords(topicText).forEach(function (w) { topicWords[w] = true; });
		var tf = {};
		sources.forEach(function (src) {
			fluencyContentWords(chunkText(src)).forEach(function (w) { tf[w] = (tf[w] || 0) + 1; });
		});
		var out = [], seen = {};
		sources.forEach(function (src, i) {
			sentencesOf(chunkText(src)).forEach(function (sent) {
				var key = lower(sent);
				if (seen[key]) return;
				seen[key] = true;
				var words = {};
				fluencyContentWords(sent).forEach(function (w) { words[w] = true; });
				var wkeys = Object.keys(words);
				if (wkeys.length < 3) return;
				var centrality = wkeys.reduce(function (a, w) {
					return a + Math.log1p(tf[w] || 0);
				}, 0) / wkeys.length;
				var topicHit = wkeys.filter(function (w) { return topicWords[w]; }).length;
				out.push({ text: trimEndChars(sent, '.!?'), source: i + 1, words: words,
					score: centrality + 0.8 * topicHit });
			});
		});
		return out;
	}
	function clusterSections(sents, maxSections) {
		var order = sents.map(function (_, i) { return i; })
			.sort(function (a, b) { return sents[b].score - sents[a].score; });
		var assigned = {}, sections = [];
		order.forEach(function (seed) {
			if (sections.length >= maxSections || assigned[seed]) return;
			var members = [seed];
			assigned[seed] = true;
			order.forEach(function (cand) {
				if (members.length >= 5 || assigned[cand]) return;
				var shared = Object.keys(sents[cand].words)
					.filter(function (w) { return sents[seed].words[w]; }).length;
				var dup = members.some(function (m) {
					var inter = Object.keys(sents[cand].words)
						.filter(function (w) { return sents[m].words[w]; }).length;
					var union = {};
					Object.keys(sents[cand].words).concat(Object.keys(sents[m].words))
						.forEach(function (w) { union[w] = true; });
					var u = Object.keys(union).length;
					return u > 0 && inter / u > 0.7;
				});
				if (shared >= 1 && !dup) { members.push(cand); assigned[cand] = true; }
			});
			var freq = {};
			members.forEach(function (m) {
				Object.keys(sents[m].words).forEach(function (w) { freq[w] = (freq[w] || 0) + 1; });
			});
			var top = Object.keys(freq).filter(function (w) {
				return !/(ed|ing|ly)$/.test(w);
			}).map(function (w) { return [w, freq[w]]; });
			if (!top.length) top = members.reduce(function (a, m) {
				return a.concat(Object.keys(sents[m].words).map(function (w) { return [w, 1]; }));
			}, []);
			top.sort(function (a, b) {
				return b[1] - a[1] || b[0].length - a[0].length || (a[0] < b[0] ? -1 : 1);
			});
			var heading = top.slice(0, 2).map(function (p) { return titleFirst(p[0]); }).join(' and ');
			sections.push({ heading: heading || 'Overview', members: members });
		});
		if (sections.length) {
			var last = sections[sections.length - 1];
			order.forEach(function (i) {
				if (!assigned[i] && last.members.length < 6) last.members.push(i);
			});
		}
		return sections;
	}
	var FLUENCY_INTROS = [
		'This piece looks at {topic}, drawing on {n} source(s).',
		'What follows is an overview of {topic}, stitched from {n} source(s) with every claim cited.',
		'Here is {topic} in brief, assembled from {n} source(s) so each point can be checked.',
	];
	var FLUENCY_CONCLUSIONS = [
		'Taken together, the sources point the same way on {topic}, and the citations above show where each claim comes from.',
		'That is the shape of {topic} as the sources tell it; anything beyond them would need fresh evidence.',
		'In the end, {topic} is best judged from the cited material itself rather than from a summary of it.',
	];
	function lowerFirstProtected(s) {
		var first = String(s).split(/\s+/)[0] || '';
		var commonStart = ('tool generation mixing retrieval seeded symbolic inactive active memory ' +
			'weights coefficients experts tiles blending answers sources users people systems models ' +
			'data code text results work time cost speed quality design library conductor router ' +
			'verifier cache training inference storage compute latency however also still instead finally')
			.split(' ');
		var lc = lower(first.replace(/^[^\w]+|[^\w]+$/g, ''));
		if ((isProtected(first, true) && commonStart.indexOf(lc) < 0) || first === 'I') return s;
		return lowerFirstChar(s);
	}
	function extractiveLongForm(topicText, sources, seedOrVoice, maxSections) {
		sources = sources || [];
		var sents = collectSentences(topicText, sources);
		if (sents.length < 4) return null;
		var sections = clusterSections(sents, Math.max(1, maxSections || 4));
		if (!sections.length) return null;
		var voice = asVoice(seedOrVoice);
		var rng = voice.rng(topicText);
		var slots = { topic: topicText, n: String(sources.length) };
		var intro = renderVariants(FLUENCY_INTROS, slots, voice) ||
			'An overview of ' + topicText + '.';
		var conclusion = renderVariants(FLUENCY_CONCLUSIONS, slots, voice.forTurn(7)) ||
			'That covers the cited material.';
		var addPool = voice.formality >= 0.6 ? CONNECTORS_ADD_FORMAL : CONNECTORS_ADD;
		var out = '# ' + titleFirst(topicText) + '\n\n' + intro + '\n';
		sections.forEach(function (section) {
			out += '\n## ' + section.heading + '\n\n';
			var para = section.members.map(function (m, j) {
				var sent = sents[m].text + ' [' + sents[m].source + '].';
				if (j > 0) {
					var low = lower(sents[m].text);
					var contrast = ['however', 'although', 'despite', 'whereas', 'in contrast']
						.some(function (w) { return low.indexOf(w) >= 0; });
					if (contrast && low.indexOf('however') !== 0 && rng.chance(0.7))
						sent = rng.pick(CONNECTORS_CONTRAST) + lowerFirstProtected(sent);
					else if (rng.chance(0.3 + 0.4 * voice.verbosity))
						sent = rng.pick(addPool) + lowerFirstProtected(sent);
				}
				return sent;
			});
			out += para.join(' ') + '\n';
		});
		out += '\n## Conclusion\n\n' + conclusion + '\n\nSources:\n';
		sources.forEach(function (src, i) { out += '[' + (i + 1) + '] ' + chunkTitle(src, i) + '\n'; });
		return out;
	}

	/* Constrained Markov blending: order-2, seeded weighted
	 * sampling, topic-keyword bias (x6 keyword, x2 neighbour) +
	 * rejection until a keyword appears (8 attempts). */
	function ConstrainedMarkov(corpus) {
		this.map = {};
		this.neighbours = {};
		var self = this;
		(corpus || []).forEach(function (line) {
			var ws = lower(line).split(/[^a-z0-9']+/i).filter(Boolean);
			for (var i = 0; i + 2 < ws.length; i++) {
				var key = ws[i] + ' ' + ws[i + 1];
				self.map[key] = self.map[key] || {};
				self.map[key][ws[i + 2]] = (self.map[key][ws[i + 2]] || 0) + 1;
			}
			ws.forEach(function (w, i) {
				for (var d = 1; d <= 3 && i + d < ws.length; d++) {
					self.neighbours[w] = self.neighbours[w] || {};
					self.neighbours[w][ws[i + d]] = true;
					self.neighbours[ws[i + d]] = self.neighbours[ws[i + d]] || {};
					self.neighbours[ws[i + d]][w] = true;
				}
			});
		});
		Object.keys(this.map).forEach(function (key) {
			self.map[key] = Object.keys(self.map[key]).map(function (w) {
				return [w, self.map[key][w]];
			}).sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : 1); });
		});
	}
	ConstrainedMarkov.prototype.generate = function (seedPhrase, keywords, maxWords, seedOrVoice) {
		var voice = asVoice(seedOrVoice);
		var kw = {};
		(keywords || []).forEach(function (k) { kw[lower(k)] = true; });
		var kwKeys = Object.keys(kw);
		for (var attempt = 0; attempt < 8; attempt++) {
			var rng = voice.forTurn(attempt + 1).rng(seedPhrase);
			var ws = lower(seedPhrase).split(/\s+/).filter(Boolean);
			if (ws.length < 2) return null;
			var out = [], shares = [];
			for (var step = 0; step < maxWords; step++) {
				var cands = this.map[ws[ws.length - 2] + ' ' + ws[ws.length - 1]];
				if (!cands) break;
				var self = this;
				var weighted = cands.map(function (pair) {
					var weight = pair[1];
					if (kw[pair[0]]) weight *= 6;
					else if (kwKeys.some(function (k) {
						return self.neighbours[k] && self.neighbours[k][pair[0]];
					})) weight *= 2;
					return [pair[0], weight];
				});
				var total = weighted.reduce(function (a, p) { return a + p[1]; }, 0);
				var roll = Number(rng.nextU64() % 10000n) / 10000 * total;
				var chosen = weighted[0][0], chosenShare = weighted[0][1] / total;
				for (var ci = 0; ci < weighted.length; ci++) {
					if (roll < weighted[ci][1]) {
						chosen = weighted[ci][0];
						chosenShare = weighted[ci][1] / total;
						break;
					}
					roll -= weighted[ci][1];
				}
				shares.push(chosenShare);
				out.push(chosen);
				ws.push(chosen);
			}
			if (out.length < 3) continue;
			if (kwKeys.length && !out.some(function (w) { return kw[w]; })) continue;
			var conf = shares.reduce(function (a, b) { return a + b; }, 0) / Math.max(1, shares.length);
			return { text: trimEndChars(seedPhrase, '. ') + ' ' + out.join(' '),
				confidence: Math.min(1, Math.max(0, conf)) };
		}
		return null;
	};
	/* markovGenerate(corpus, seed, n): corpus = string or lines;
	 * seed = seed phrase (string with >=2 words) or numeric/string
	 * RNG seed (phrase taken from the first corpus line). Returns
	 * {text, confidence} or null. Deterministic for a given seed. */
	function markovGenerate(corpus, seed, n, keywords) {
		var lines = Array.isArray(corpus) ? corpus.map(String)
			: String(corpus || '').split(/\n+/).filter(Boolean);
		if (!lines.length) return null;
		var phrase, voice;
		if (typeof seed === 'string' && wordCount(seed) >= 2) {
			phrase = seed;
			voice = Voice.orion(hashSeed(lines.join('\n')));
		} else {
			phrase = lower(lines[0]).split(/[^a-z0-9']+/i).filter(Boolean).slice(0, 2).join(' ');
			voice = Voice.orion(seed == null ? 0 : seed);
		}
		return new ConstrainedMarkov(lines).generate(phrase, keywords || [], n || 10, voice);
	}

	/* Fuzzy intent: canonical synonyms + soft token Dice (edit-
	 * distance aligned) + char-trigram Dice, 0.65/0.35 blend. */
	var CANON = { wanna: 'want', gonna: 'going', pls: 'please', plz: 'please', thx: 'thanks',
		ty: 'thanks', hi: 'hello', hey: 'hello', heyy: 'hello', hiya: 'hello', yo: 'hello',
		bye: 'goodbye', cya: 'goodbye', info: 'information', pics: 'pictures', pic: 'picture',
		docs: 'documents', app: 'application', code: 'code', program: 'code', script: 'code',
		fix: 'repair', crash: 'repair', crashing: 'repair', broken: 'repair', bug: 'repair',
		error: 'repair', remind: 'reminder', alarm: 'reminder', summarise: 'summarize',
		tldr: 'summarize', explain: 'explain', describe: 'explain', weather: 'weather',
		forecast: 'weather', rain: 'weather', temperature: 'weather' };
	function canonTokens(q) {
		var drop = {};
		'please the a an my me to for with this that it is are i you can could keeps keep just'
			.split(' ').forEach(function (w) { drop[w] = true; });
		return lower(q).split(/[^\p{L}\p{N}']+/u).filter(function (w) { return w && !drop[w]; })
			.map(function (w) {
				var collapsed = '', run = 0, prev = '';
				w.split('').forEach(function (c) {
					run = c === prev ? run + 1 : 1;
					prev = c;
					if (run <= 2) collapsed += c;
				});
				var t = collapsed.replace(/'+$/, '');
				if (t === "how's") t = 'how';
				else if (t === "what's") t = 'what';
				else if (t === "don't") t = 'do';
				else if (t === 'cant' || t === "can't") t = 'cannot';
				else if (t === 'u') t = 'you';
				else if (t === 'ur') t = 'your';
				return CANON[t] || t;
			});
	}
	function editDistance(a, b) {
		var prev = [];
		for (var j = 0; j <= b.length; j++) prev.push(j);
		for (var i = 1; i <= a.length; i++) {
			var cur = [i];
			for (var k = 1; k <= b.length; k++)
				cur.push(Math.min(prev[k] + 1, cur[k - 1] + 1,
					prev[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1)));
			prev = cur;
		}
		return prev[b.length];
	}
	function tokenSim(a, b) {
		if (a === b) return 1;
		if (a.length >= 4 && b.length >= 4 &&
			(a.indexOf(b.slice(0, 4)) === 0 || b.indexOf(a.slice(0, 4)) === 0)) return 0.8;
		var d = editDistance(a, b), max = Math.max(a.length, b.length);
		return max >= 5 && d <= 2 ? 1 - d / max : 0;
	}
	function trigrams(s) {
		var padded = '  ' + s + ' ', out = {};
		for (var i = 0; i + 3 <= padded.length; i++) out[padded.slice(i, i + 3)] = true;
		return out;
	}
	var BUILTIN_INTENTS = [
		['greeting', ['hello', 'hello there', 'good morning', 'good afternoon', 'how are you', 'how is it going', 'how are things']],
		['farewell', ['goodbye', 'see you later', 'talk soon', 'good night']],
		['thanks', ['thanks', 'thank you very much', 'appreciate it']],
		['reminder', ['remind me to', 'set a reminder', 'do not let me forget']],
		['summarize', ['summarize this', 'give me the summary', 'short version please']],
		['explain', ['explain this', 'how does this work', 'what does this mean']],
		['code_help', ['help with code', 'this code is broken', 'debug this program', 'write a function']],
		['weather', ['what is the weather', 'will it rain', 'weather forecast today']],
		['search', ['search the web for', 'look this up online', 'find information about']],
		['long_form', ['write an essay about', 'write a report on', 'long article about', 'detailed writeup']],
	];
	function fuzzyIntent(query, exemplars, bar) {
		exemplars = exemplars || BUILTIN_INTENTS;
		if (bar == null) bar = 0.35;
		var qt = canonTokens(query);
		if (!qt.length) return null;
		var qTri = trigrams(qt.join(' '));
		var best = null;
		exemplars.forEach(function (pair) {
			pair[1].forEach(function (phrase) {
				var pt = canonTokens(phrase);
				if (!pt.length) return;
				function align(from, to) {
					return from.reduce(function (a, x) {
						return a + Math.max.apply(null, to.map(function (y) { return tokenSim(x, y); }));
					}, 0);
				}
				var tokenDice = 2 * align(qt, pt) / (qt.length + pt.length);
				var coverage = align(pt, qt) / pt.length;
				tokenDice = 0.5 * tokenDice + 0.5 * coverage;
				var pTri = trigrams(pt.join(' '));
				var inter = Object.keys(qTri).filter(function (t) { return pTri[t]; }).length;
				var triDice = 2 * inter / Math.max(1, Object.keys(qTri).length + Object.keys(pTri).length);
				var score = 0.65 * tokenDice + 0.35 * triDice;
				if (!best || score > best.confidence) best = { intent: pair[0], confidence: score };
			});
		});
		return best && best.confidence >= bar ? best : null;
	}
	/* Naturalness metrics: distinct-1/2, repetition, sentence
	 * length variance, connector density. */
	function naturalness(texts) {
		var unigrams = {}, bigrams = {}, totalWords = 0, totalBigrams = 0;
		var sentLens = [], connectors = 0;
		var connectorWords = {};
		('also however therefore since because although meanwhile furthermore additionally still ' +
		 'instead finally first next then so').split(' ')
			.forEach(function (w) { connectorWords[w] = true; });
		(texts || []).forEach(function (text) {
			var ws = lower(text).split(/[^a-z0-9']+/i).filter(Boolean);
			totalWords += ws.length;
			ws.forEach(function (w, i) {
				unigrams[w] = (unigrams[w] || 0) + 1;
				if (connectorWords[w]) connectors++;
				if (i + 1 < ws.length) {
					var bg = w + ' ' + ws[i + 1];
					bigrams[bg] = (bigrams[bg] || 0) + 1;
					totalBigrams++;
				}
			});
			sentencesOf(text).forEach(function (s) { sentLens.push(wordCount(s)); });
		});
		if (!totalWords) return { distinct1: 0, distinct2: 0, repetition: 0,
			avgSentenceLen: 0, sentenceLenVariance: 0, connectorDensity: 0 };
		var avg = sentLens.length
			? sentLens.reduce(function (a, b) { return a + b; }, 0) / sentLens.length : 0;
		var variance = sentLens.length
			? sentLens.reduce(function (a, l) { return a + (l - avg) * (l - avg); }, 0) / sentLens.length : 0;
		return {
			distinct1: Object.keys(unigrams).length / totalWords,
			distinct2: totalBigrams ? Object.keys(bigrams).length / totalBigrams : 0,
			repetition: 1 - Object.keys(unigrams).length / totalWords,
			avgSentenceLen: avg, sentenceLenVariance: variance,
			connectorDensity: connectors / totalWords,
		};
	}

	/* ============================================================
	 * pseudo_longform.rs — grounded long-form, opinion argument
	 * graph, multi-hop triples, analogy, factuality + critique.
	 * Honesty contract: factual long-form is grounded in supplied
	 * sources with [n] citations; without sources it composes an
	 * analytic scaffold and says so instead of inventing facts.
	 * ============================================================ */
	function pickSeeded(seed, salt, xs) {
		var v = (toU64(seed) ^ ((BigInt(salt) * 0x9e3779b97f4a7c15n) & MASK64)) & MASK64;
		return xs[Number(v % BigInt(xs.length))];
	}
	function cleanTopic(t) {
		return trimEndChars(String(t).trim(), '?.!').trim().replace(/^the /, '').trim();
	}
	function topicAfter(q, markers) {
		var l = lower(q);
		for (var i = 0; i < markers.length; i++) {
			var pos = l.indexOf(markers[i]);
			if (pos >= 0) {
				var t = cleanTopic(String(q).slice(pos + markers[i].length));
				t = t.split(' using ')[0].split(' based on ')[0];
				if (t.length >= 3) return t;
			}
		}
		return null;
	}
	function longformSentences(text) {
		return String(text).split(/[.!?\n]/).map(function (s) { return s.trim(); })
			.filter(function (s) { return s.length > 25; });
	}
	function topicKeywords(topicText) {
		return lower(topicText).split(/[^a-z0-9]+/i).filter(function (w) {
			return w.length > 3 && ['with', 'from', 'that', 'this', 'about', 'their', 'there']
				.indexOf(w) < 0;
		});
	}
	var LONGFORM_SECTIONS = ['Framing', 'How it works', 'Evidence and grounding',
		'Trade-offs and failure modes', 'Implications', 'Conclusion'];

	/* BM25 ranking (k1 via 2.2 numerator / 1.2 norm, b=0.75) with
	 * prefix term matching, as in rank_documents. */
	function rankDocuments(topicText, docs) {
		var q = topicKeywords(topicText);
		if (!q.length || !docs.length) return [];
		var docToks = docs.map(function (d) {
			return lower(d).split(/[^a-z0-9]+/i).filter(function (w) { return w.length > 2; });
		});
		var avgLen = docToks.reduce(function (a, t) { return a + t.length; }, 0) /
			Math.max(1, docs.length);
		var idfs = q.map(function (term) {
			var df = docToks.filter(function (d) {
				return d.some(function (t) { return t.indexOf(term) === 0; });
			}).length;
			return Math.max(0.05, Math.log(1 + (docs.length - df + 0.5) / (df + 0.5)));
		});
		var scored = [];
		docToks.forEach(function (toks, i) {
			var score = 0;
			q.forEach(function (term, ti) {
				var tf = toks.filter(function (t) {
					return t.indexOf(term) === 0 || term.indexOf(t) === 0;
				}).length;
				if (!tf) return;
				var norm = 1 - 0.75 + 0.75 * (toks.length / Math.max(1, avgLen));
				score += idfs[ti] * (tf * 2.2) / (tf + 1.2 * norm);
			});
			if (score > 0) scored.push([i, score]);
		});
		return scored.sort(function (a, b) { return b[1] - a[1]; });
	}
	/* BM25-ranked docs, then MMR sentence picking (>0.65 covered
	 * by a chosen sentence = redundant). */
	function selectGroundedSentences(topicText, sources, max) {
		var ranked = rankDocuments(topicText, sources);
		var kws = topicKeywords(topicText);
		var cand = [];
		ranked.slice(0, 8).forEach(function (pair, rank) {
			longformSentences(sources[pair[0]]).forEach(function (s, sentI) {
				var sl = lower(s);
				var hits = kws.filter(function (k) { return sl.indexOf(k) >= 0; }).length;
				if (hits > 0 || (rank === 0 && sentI < 3))
					cand.push([pair[1] * (0.5 + hits / Math.max(1, kws.length)), s, pair[0] + 1]);
			});
		});
		cand.sort(function (a, b) { return b[0] - a[0]; });
		function wordSet(s) {
			var set = {};
			lower(s).split(/[^a-z0-9]+/i).filter(function (w) { return w.length > 3; })
				.forEach(function (w) { set[w] = true; });
			return set;
		}
		var chosen = [], chosenSets = [];
		cand.forEach(function (entry) {
			if (chosen.length >= max) return;
			var set = wordSet(entry[1]);
			var redundant = chosenSets.some(function (prev) {
				var inter = Object.keys(set).filter(function (w) { return prev[w]; }).length;
				return inter / Math.max(1, Object.keys(set).length) > 0.65;
			});
			if (!redundant) {
				chosen.push({ text: entry[1], cite: entry[2] });
				chosenSets.push(set);
			}
		});
		return chosen;
	}

	/* Hand-checked local knowledge base (pseudo_longform.rs):
	 * grounding source cited like any other, only on topic match. */
	var KNOWLEDGE_BASE = [
		[['photosynthesis'], 'Photosynthesis is the process by which green plants, algae, and some bacteria convert light energy, water, and carbon dioxide into glucose and oxygen. It sustains nearly all life on Earth either directly or indirectly, and it is the source of most atmospheric oxygen.'],
		[['gravity', 'gravitation'], "Gravity is the attraction between masses; in general relativity it is described as the curvature of spacetime caused by mass and energy. Near Earth's surface it accelerates falling objects at about 9.8 metres per second squared, neglecting air resistance."],
		[['evolution', 'natural selection'], 'Evolution is change in the heritable characteristics of populations over generations, driven by mutation, recombination, genetic drift, and natural selection. Natural selection favours traits that increase reproductive success in a given environment, which is how adaptation accumulates without foresight.'],
		[['internet'], 'The Internet is a global network of networks that exchange data using the TCP/IP protocol suite, routing packets across independent providers. The World Wide Web is one service running on it, built from HTTP, URLs, and HTML documents linked by hypertext.'],
		[['encryption', 'cryptography'], 'Encryption transforms readable data into ciphertext using a key, so that only holders of the correct key can recover the original. Modern systems combine fast symmetric ciphers for bulk data with public-key methods for exchanging keys and proving identity.'],
		[['climate'], "Earth's climate is driven by energy from the Sun balanced against infrared radiation escaping to space, with greenhouse gases slowing that escape. Increasing carbon dioxide and methane concentrations from fossil fuel use warm the surface and oceans, shifting weather patterns and sea level."],
		[['electricity', 'electric current'], 'Electric current is the flow of electric charge, usually electrons through a conductor, driven by a voltage difference. Power in a circuit is voltage multiplied by current, and resistance converts electrical energy into heat.'],
		[['rust ownership', 'ownership'], 'Rust ownership is a compile-time discipline where each value has one owner, values are dropped when the owner goes out of scope, and borrowing is checked by the borrow checker. This prevents data races and use-after-free errors in safe code without a garbage collector.'],
		[['database'], 'A database stores structured data so it can be queried and updated reliably, with indexes trading write cost and space for much faster lookups. Transactions group changes so they either all apply or none do, preserving consistency under crashes and concurrency.'],
		[['neural network'], 'A neural network is a parameterized function composed of layers of weighted sums and nonlinearities, trained by adjusting weights to reduce a loss. Its capacity comes from composition: simple units combine into features, and features into decisions, at the cost of large training data and compute.'],
		[['battery', 'batteries'], 'A rechargeable battery stores energy chemically and releases it as electrical current, with capacity, cycle life, and safety traded against each other by chemistry. Lithium-ion cells dominate portable and vehicle use because of their high energy density, though they degrade with heat, age, and deep cycling.'],
		[['solar'], 'Solar photovoltaic cells convert sunlight directly into electricity when photons free electrons in a semiconductor junction. Output varies with irradiance, temperature, and angle, so solar generation pairs naturally with storage or grid balancing.'],
		[['wind energy', 'wind turbine'], 'Wind turbines convert the kinetic energy of moving air into electricity, with available power rising with the cube of wind speed. Siting, grid connection, and variability management matter as much as the turbine itself.'],
		[['water cycle'], 'The water cycle moves water between oceans, land, and atmosphere through evaporation, condensation, precipitation, and runoff. It redistributes both water and heat, and land use changes can alter local rainfall, flooding, and groundwater recharge.'],
		[['plate tectonics', 'earthquake'], "Plate tectonics describes Earth's rigid outer shell as plates moving over a ductile mantle, driven by mantle convection and slab pull. Where plates collide, separate, or slide past each other, the result is mountains, volcanoes, and earthquakes."],
		[['immune system'], 'The immune system distinguishes self from non-self using innate defences that act quickly and adaptive defences that learn specific threats. Vaccines train the adaptive system with a safe preview of a pathogen so a real encounter is met with memory rather than a first response.'],
		[['antibiotic'], 'Antibiotics kill or inhibit bacteria by targeting structures bacteria have and human cells lack, such as cell walls or bacterial ribosomes. They do not work on viruses, and overuse selects for resistant bacteria, which is why stewardship matters.'],
		[['relativity'], 'Special relativity says the speed of light is constant for all observers, so time dilation and length contraction follow for objects moving near light speed. General relativity extends this: mass and energy curve spacetime, and that curvature is what we experience as gravity.'],
		[['quantum computing', 'quantum computer'], 'Quantum computers use qubits that can exist in superposition and become entangled, letting certain algorithms exploit interference to solve specific problems faster than classical machines. They are not faster at everything, and error correction remains the central engineering challenge.'],
		[['compiler'], 'A compiler translates source code through lexing, parsing, semantic analysis, optimization, and code generation into machine code or bytecode. Each stage either preserves meaning while changing representation, or rejects programs whose meaning is ill-formed.'],
		[['operating system'], 'An operating system manages hardware resources, schedules processes, enforces memory isolation, and provides filesystems and device drivers. Its core trade-off is protection versus performance: every boundary crossing costs time but contains failures.'],
		[['dna', 'genome'], 'DNA stores hereditary information as a sequence of four bases, read in triplets that specify amino acids for building proteins. Copying errors, called mutations, create variation; repair mechanisms keep the error rate low but not zero.'],
		[['black hole'], 'A black hole is a region where gravity is so strong that nothing, including light, can escape from inside its event horizon. Black holes form from collapsed massive stars and grow by accreting matter and merging with each other.'],
		[['tides', 'tide'], "Tides are caused mainly by the Moon's gravity pulling differently on the near and far sides of Earth, producing two bulges of water. The Sun contributes a smaller effect, and local coastline shape decides the actual timing and height."],
		[['forest', 'forests'], 'Forests store carbon in wood and soil, regulate local rainfall through transpiration, and support a large share of terrestrial species. Deforestation releases stored carbon and fragments habitats, effects that reforestation only partly reverses on human timescales.'],
		[['ocean', 'oceans'], "Oceans cover most of Earth's surface, absorb a large share of excess heat and carbon dioxide, and drive weather through currents and evaporation. Warming and acidification stress marine ecosystems, especially coral reefs and shell-forming organisms."],
	];
	function kbGrounding(topicText) {
		var t = lower(topicText);
		var hit = KNOWLEDGE_BASE.filter(function (pair) {
			return pair[0].some(function (k) { return t.indexOf(k) >= 0; });
		})[0];
		return hit ? hit[1] : null;
	}

	/* Structural analogy: source domain + explicit mapping. */
	var ANALOGIES = [
		[['internet', 'network', 'routing'], 'Think of it as a postal system: packets are envelopes, routers are sorting offices, and protocols are the addressing conventions everyone agrees on so mail crosses networks nobody centrally owns. The mapping breaks where data copies for free and letters do not.'],
		[['encryption', 'cryptography', 'security'], 'Think of it as a sealed envelope inside a locked box: the envelope hides contents, the lock proves only the key-holder opens it, and signatures are wax seals that show tampering. The mapping breaks because digital keys copy perfectly, so key management is the whole game.'],
		[['compiler', 'translation', 'language'], 'Think of it as a translator who first checks grammar, then meaning, then rewrites for a new audience without changing what was said. Optimization is the editor tightening prose; the mapping breaks because a compiler must preserve meaning exactly, not approximately.'],
		[['database', 'index', 'storage'], 'Think of it as a library with a card catalogue: the catalogue (index) costs effort to maintain but turns searching every shelf into a direct walk. Transactions are the rule that a book is either fully checked out or not at all.'],
		[['immune', 'vaccine'], 'Think of it as a security team with a photo wall: innate defences are guards who challenge anything unfamiliar, adaptive immunity keeps mugshots of past intruders, and a vaccine is a training drill with a harmless stand-in.'],
		[['electric', 'circuit', 'voltage'], 'Think of it as water in pipes: voltage is pressure, current is flow rate, resistance is a narrow section, and a battery is a pump. The mapping breaks for alternating current and fields, but it predicts everyday circuit behaviour well.'],
		[['evolution', 'selection'], 'Think of it as a manuscript copied by hand for a thousand generations: small copying errors appear, editors keep the versions that read best in their environment, and no single author planned the final text.'],
		[['gravity', 'orbit', 'relativity'], 'Think of it as a heavy ball denting a stretched sheet: smaller balls roll toward the dent not because they are pulled, but because the surface itself is curved. Orbits are paths that keep missing the centre.'],
		[['battery', 'storage', 'energy'], 'Think of it as a water tower: charging pumps water up slowly, discharging lets it flow down on demand, and capacity is tank size while power is pipe width. Confusing those two is the most common storage mistake.'],
		[['neural', 'learning', 'model', 'ai'], 'Think of it as a mixing desk with millions of knobs: training nudges knobs so the output sounds closer to the target, and nobody labels what each knob means. The mapping breaks because the desk rewires its own channels as it learns.'],
		[['climate', 'carbon', 'warming'], 'Think of it as a bathtub: emissions are the tap, natural absorption is a slow drain, and temperature tracks the water level, not the tap setting. Turning the tap down stops the rise; it does not quickly empty the tub.'],
		[['memory', 'cache', 'brain'], 'Think of it as a desk beside a warehouse: the desk (cache) holds what you are using now, the warehouse (storage) holds everything, and the art is predicting what belongs on the desk. Every trip to the warehouse costs time.'],
	];
	function analogyFor(topicText) {
		var t = lower(topicText);
		var hit = ANALOGIES.filter(function (pair) {
			return pair[0].some(function (k) { return t.indexOf(k) >= 0; });
		})[0];
		if (hit) return hit[1];
		var domain = pickSeeded(hashSeed(topicText), 11,
			['a thermostat', 'a river delta', 'a workshop', 'an orchestra', 'a garden', 'a harbour']);
		return 'Think of ' + topicText + ' as ' + domain + ': inputs arrive, something regulates ' +
			'or transforms them, feedback corrects drift, and outputs depend as much on the ' +
			'constraints as on the parts. The useful question the analogy raises is where the ' +
			'feedback loop is — and what happens when it saturates.';
	}

	/* Multi-hop graph reasoning over parsed triples. */
	function parseTriples(text) {
		var rels = [' is the parent of ', ' is parent of ', ' works at ', ' lives in ',
			' is located in ', ' belongs to ', ' is a ', ' is an ', ' is ', ' has ', ' owns ',
			' leads ', ' founded ', ' orbits ', ' contains '];
		var out = [];
		String(text).split(/[.;\n]/).forEach(function (sent) {
			var s = trimEndChars(sent.trim(), '?');
			if (s.length < 8) return;
			var sl = lower(s);
			for (var i = 0; i < rels.length; i++) {
				var pos = sl.indexOf(rels[i]);
				if (pos >= 0) {
					var subj = s.slice(0, pos).trim().replace(/^Facts:/, '').trim();
					var obj = s.slice(pos + rels[i].length).trim();
					if (subj.length >= 2 && obj.length >= 2 && wordCount(subj) <= 5)
						out.push({ subject: subj, relation: rels[i].trim(), object: obj });
					break;
				}
			}
		});
		return out;
	}
	function multihopPath(triples, from, to) {
		var adj = {};
		triples.forEach(function (t) {
			var a = lower(t.subject), b = lower(t.object);
			adj[a] = adj[a] || []; adj[a].push([b, t]);
			adj[b] = adj[b] || []; adj[b].push([a, t]);
		});
		var start = lower(from), goal = lower(to);
		var prev = {}, seen = {}, queue = [start];
		seen[start] = true;
		while (queue.length) {
			var cur = queue.shift();
			if (cur === goal) break;
			(adj[cur] || []).forEach(function (edge) {
				if (!seen[edge[0]]) {
					seen[edge[0]] = true;
					prev[edge[0]] = [cur, edge[1]];
					queue.push(edge[0]);
				}
			});
		}
		if (!prev[goal] && start !== goal) return null;
		var path = [], cur2 = goal;
		while (cur2 !== start) {
			if (!prev[cur2]) return null;
			path.push(prev[cur2][1]);
			cur2 = prev[cur2][0];
		}
		return path.reverse();
	}
	function composeMultihop(query, sources) {
		var triples = parseTriples(query);
		(sources || []).forEach(function (src) {
			triples = triples.concat(parseTriples(src));
		});
		if (triples.length < 2) return null;
		var qpart = String(query).split(/[.;]/).pop();
		var entities = [];
		triples.forEach(function (t) {
			[t.subject, t.object].forEach(function (e) {
				if (lower(qpart).indexOf(lower(e)) >= 0 && entities.indexOf(e) < 0) entities.push(e);
			});
		});
		if (entities.length >= 2) {
			var path = multihopPath(triples, entities[0], entities[1]);
			if (path) {
				var out = 'Multi-hop chain (' + path.length + ' hop(s)) from ' + entities[0] +
					' to ' + entities[1] + ':\n';
				path.forEach(function (t, i) {
					out += (i + 1) + '. ' + t.subject + ' ' + t.relation + ' ' + t.object + '\n';
				});
				out += '\nTherefore ' + entities[0] + ' connects to ' + entities[1] + ' through ' +
					Math.max(0, path.length - 1) +
					' intermediate step(s); each hop is a stated fact, not an inference.\n';
				return { text: out, confidence: 0.9 };
			}
		}
		if (entities.length) {
			var chain = [entities[0]], cur = entities[0];
			for (var step = 0; step < 6; step++) {
				var next = triples.filter(function (t) {
					return lower(t.subject) === lower(cur) && !chain.some(function (c) {
						return lower(c) === lower(t.object);
					});
				})[0];
				if (!next) break;
				chain.push(next.object);
				cur = next.object;
			}
			if (chain.length >= 3) return {
				text: 'Following the stated facts from ' + entities[0] + ': ' +
					chain.join(' → ') + '.\nEach arrow is a given fact; the conclusion is the ' +
					'end of the chain, ' + chain[chain.length - 1] + '.\n',
				confidence: 0.88,
			};
		}
		return null;
	}
	function verbalizeRelation(rel) {
		if (rel === 'is a' || rel === 'is an') return 'is a kind of';
		if (rel === 'is the parent of' || rel === 'is parent of') return 'is a parent of';
		return rel;
	}
	function verbalizeTriples(triples) {
		if (!triples.length) return '';
		var connectives = ['', 'That connects onward: ', 'From there, ', 'In turn, ',
			'And further, ', 'Following that thread, '];
		return triples.slice(0, 8).map(function (t, i) {
			return connectives[Math.min(i, connectives.length - 1)] + titleFirst(t.subject) +
				' ' + verbalizeRelation(t.relation) + ' ' + trimEndChars(t.object, '.') + '. ';
		}).join('').trim();
	}

	/* Opinion: multi-perspective argument graph, conditional
	 * recommendation, never a single asserted "view". */
	function argumentGraph(question) {
		var topicText = topicAfter(question, ['should i ', 'should we ', 'should you ']) ||
			topicAfter(question, ['think about ', 'opinion on ', 'pros and cons of ']) ||
			cleanTopic(question);
		return {
			claim: topicText,
			supporting: [
				'If ' + topicText + ' solves a problem you actually have, the upside is concrete and testable rather than theoretical.',
				'Reversible, small-scale trials convert this from an opinion question into a measurement.',
				'Early adoption compounds: skills and infrastructure built now stay useful even if the specific choice changes.',
			],
			opposing: [
				'If ' + topicText + ' mostly solves a problem you do not have, its costs — time, money, complexity, lock-in — are paid for nothing.',
				'Opportunity cost is real: the same effort spent on the current approach often wins quietly.',
				'Failure modes are usually discovered late, after commitment makes retreat expensive.',
			],
			criteria: [
				'Does it address a measured bottleneck, or an imagined one?',
				'What is the total cost including maintenance and exit?',
				'Can you trial it reversibly and measure the result?',
				'What breaks first at 10x scale or under adversarial conditions?',
			],
		};
	}
	function composeOpinion(question) {
		var g = argumentGraph(question);
		var out = 'Short answer: it depends on criteria, not vibes — here is the argument graph for "' +
			g.claim + '".\n\n**The case for**\n';
		g.supporting.forEach(function (s) { out += '- ' + s + '\n'; });
		out += '\n**The case against**\n';
		g.opposing.forEach(function (s) { out += '- ' + s + '\n'; });
		out += '\n**Deciding criteria**\n';
		g.criteria.forEach(function (c) { out += '- ' + c + '\n'; });
		out += '\n**Conditional recommendation:** if the first criterion is clearly yes and a ' +
			'reversible trial is possible, trial it small and measure; if either is no, defer ' +
			'and spend the effort on the measured bottleneck instead. Anyone giving you an ' +
			'unconditional answer here is selling something.\n';
		return { text: out, confidence: 0.83 };
	}
	/* Creative composition (openly generative template, seeded). */
	function composeStory(prompt) {
		var seed = hashSeed(prompt);
		var subject = topicAfter(prompt, ['story about ', 'tale about ', 'scene about ', 'about ']) ||
			'a keeper of small, forgotten things';
		var name = pickSeeded(seed, 2, ['Mara', 'Juno', 'Ellis', 'Noor', 'Tomas', 'Ivy']);
		var place = pickSeeded(seed, 3, ['a town where the clocks ran backwards on Tuesdays',
			'a lighthouse that guided ships through fog that had not formed yet',
			'a market that only opened during eclipses',
			'a library whose books rewrote their endings at night']);
		var object = pickSeeded(seed, 4, ['a brass key with no matching lock',
			'a letter addressed to tomorrow', 'a seed that hummed in the dark',
			'a map whose roads moved when unobserved']);
		var text = '# ' + titleFirst(subject) + '\n\n' + name + ' lived in ' + place +
			', and for years that had been enough. Then, on the morning the story of ' + subject +
			' truly begins, ' + name + ' found ' + object + '.\n\n"You shouldn\'t touch that," ' +
			'said the oldest person ' + name + ' knew, which is how ' + name + ' knew it mattered. ' +
			'The first attempt to understand it failed the way first attempts do: confidently, and ' +
			'in public. The second failed quietly, which hurt more and taught more.\n\nWhat changed ' +
			'was not the object but the question. Instead of asking what it was for, ' + name +
			' asked who it was for — and the answer pointed back at ' + subject +
			', at everything the town had agreed not to discuss. That night ' + name +
			' made the choice the story had been circling since its first line: not the safe one, ' +
			'not the glorious one, but the honest one.\n\nBy morning, ' + place +
			' looked the same, which is how real change usually looks. But ' + name + ' carried ' +
			object + ' openly now, and other people had started, one by one, to ask better questions too.\n';
		return { text: text, confidence: 0.84 };
	}
	function composePoem(prompt) {
		var seed = hashSeed(prompt);
		var subject = topicAfter(prompt, ['poem about ', 'haiku about ', 'song about ', 'about ']) ||
			'the turning season';
		if (lower(prompt).indexOf('haiku') >= 0) {
			var a = pickSeeded(seed, 5, ['cold light on still water', 'first frost on the gate', 'dusk settles softly']);
			var b = pickSeeded(seed, 6, ['the world holds its breath a while', 'something old remembers spring', 'a single bird crosses over']);
			var c = pickSeeded(seed, 7, ['morning, anyway', 'and still, we begin', 'the kettle sings']);
			return { text: a + '\n' + b + '\n' + c + '\n\n— on ' + subject + '\n', confidence: 0.84 };
		}
		return { text: 'On ' + subject + '\n\nThey told us ' + subject + ' would arrive like weather,\n' +
			'all at once and impossible to argue with.\nInstead it came like a habit —\n' +
			'small, repeated, easy to miss\nuntil the day we looked up\n' +
			'and the whole sky had changed its mind.\n\nSo keep the door unlatched.\n' +
			'Keep a chair for the unexpected.\nWhat is coming has already begun;\n' +
			'it is only waiting for us to notice.\n', confidence: 0.84 };
	}

	/* Factuality checker vs sources: cited/numeric claim sentences
	 * are supported when content words substantially overlap the
	 * sources (>=0.30) and every number appears in the sources. */
	function factualityContentWords(s) {
		var set = {};
		lower(s).split(/[^a-z0-9]+/i).filter(function (w) {
			return w.length > 3 && ['this', 'that', 'with', 'from', 'have', 'will', 'would',
				'there', 'their', 'which', 'about'].indexOf(w) < 0;
		}).forEach(function (w) { set[w] = true; });
		return set;
	}
	function numericTokens(s) {
		return String(s).split(/[^0-9.]+/).filter(function (t) { return /\d/.test(t); })
			.map(function (t) { return t.replace(/^\.+|\.+$/g, ''); });
	}
	function checkFactuality(text, sources) {
		var sourceWords = {}, sourceNumbers = {};
		(sources || []).forEach(function (d) {
			Object.keys(factualityContentWords(d)).forEach(function (w) { sourceWords[w] = true; });
			numericTokens(d).forEach(function (n) { sourceNumbers[n] = true; });
		});
		var report = { checked: 0, supported: 0, unsupported: [] };
		var protectedText = String(text).replace(/(\d)\.(\d)/g, '$1\u0001$2');
		protectedText.split(/[.\n]/).forEach(function (sent) {
			var s = sent.replace(/\u0001/g, '.').trim();
			if (s.length < 30 || s[0] === '#') return;
			var cited = /\[\d/.test(s);
			var stripped = '', depth = 0;
			s.split('').forEach(function (c) {
				if (c === '[') depth++;
				else if (c === ']') depth = Math.max(0, depth - 1);
				else if (depth === 0) stripped += c;
			});
			var nums = numericTokens(stripped);
			if (!cited && !nums.length) return;
			report.checked++;
			var words = factualityContentWords(s);
			var wkeys = Object.keys(words);
			var overlap = wkeys.length
				? wkeys.filter(function (w) { return sourceWords[w]; }).length / wkeys.length : 0;
			var numbersOk = nums.every(function (n) { return sourceNumbers[n]; });
			if (numbersOk && overlap >= 0.30) report.supported++;
			else report.unsupported.push(s);
		});
		report.score = report.checked === 0 ? 1 : report.supported / report.checked;
		return report;
	}
	function critiqueText(text, sources) {
		var issues = [];
		var sents = String(text).split(/[.\n]/).map(function (s) {
			return s.trim().toLowerCase();
		}).filter(function (s) { return s.length > 40; });
		var seen = {}, dupes = 0;
		sents.forEach(function (s) { if (seen[s]) dupes++; seen[s] = true; });
		if (dupes > 0) issues.push(dupes + ' duplicated sentence(s)');
		var fact = checkFactuality(text, sources);
		if (fact.unsupported.length)
			issues.push(fact.unsupported.length + ' unsupported cited/numeric claim(s)');
		var words = wordCount(text);
		if (words > 0) {
			var low = lower(text);
			var hedges = ['maybe', 'perhaps', 'possibly', 'might'].reduce(function (a, h) {
				return a + (low.split(h).length - 1);
			}, 0);
			if (Math.floor(hedges * 100 / words) > 3) issues.push('over-hedged');
			var longSents = String(text).split('.')
				.filter(function (s) { return wordCount(s) > 45; }).length;
			if (longSents > 2) issues.push(longSents + ' overlong sentence(s)');
		}
		return { issues: issues, quality: Math.min(1, Math.max(0, 1 - 0.12 * issues.length)),
			factuality: fact };
	}
	/* Revise: drop duplicated sentences and unsupported numeric
	 * claims, collapse blank lines. */
	function reviseText(text, sources) {
		var fact = checkFactuality(text, sources);
		var unsupported = {};
		fact.unsupported.forEach(function (s) { unsupported[s.trim().toLowerCase()] = true; });
		var fixes = [], seen = {}, outLines = [];
		String(text).split('\n').forEach(function (line) {
			if (!line.trim() || line.replace(/^\s+/, '')[0] === '#') {
				outLines.push(line);
				return;
			}
			var kept = [];
			line.split('. ').forEach(function (part) {
				var p = trimEndChars(part.trim(), '.');
				if (!p) return;
				var key = lower(p);
				if (unsupported[key]) { fixes.push('removed unsupported claim'); return; }
				if (p.length > 40 && seen[key]) { fixes.push('removed duplicate sentence'); return; }
				seen[key] = true;
				kept.push(p);
			});
			if (kept.length) outLines.push(kept.join('. ') + '.');
		});
		var revised = outLines.join('\n');
		while (revised.indexOf('\n\n\n') >= 0) revised = revised.split('\n\n\n').join('\n\n');
		return { text: revised, fixes: fixes };
	}
	function selfCritiqueRevise(text, sources) {
		var current = text;
		for (var round = 0; round < 3; round++) {
			var revised = reviseText(current, sources);
			if (!revised.fixes.length || revised.text === current) break;
			current = revised.text;
		}
		return { text: current, critique: critiqueText(current, sources) };
	}
	/* critique(text, chunks): issues/quality + factuality report
	 * + self-critique-revised text. */
	function critique(text, chunks) {
		var sources = chunkTexts(chunks);
		var c = critiqueText(text, sources);
		c.revised = selfCritiqueRevise(text, sources).text;
		return c;
	}

	/* compose_longform: outline -> sections, grounded sentences
	 * cited [n]; ungrounded = honest analytic scaffold. */
	function composeLongformTopic(topicText, sources) {
		var seed = hashSeed(topicText);
		var allSources = (sources || []).slice();
		var kb = kbGrounding(topicText);
		var kbUsed = kb !== null;
		if (kbUsed) allSources.push(kb);
		var grounded = selectGroundedSentences(topicText, allSources, 12);
		var hasSources = grounded.length > 0;
		var out = '# ' + titleFirst(topicText) + '\n\n' +
			pickSeeded(seed, 1, ['This piece works through', 'What follows examines',
				'Here is a structured look at']) + ' ' + topicText + '\n\nOutline: ' +
			LONGFORM_SECTIONS.join(' → ') + '.\n\n';
		var gi = 0;
		function take(n) {
			var s = '';
			for (var i = 0; i < n && gi < grounded.length; i++, gi++)
				s += titleFirst(trimEndChars(grounded[gi].text, '.')) + ' [' + grounded[gi].cite + ']. ';
			return s;
		}
		out += '## Framing\n\nThe central question with ' + topicText +
			' is not whether it matters, but under what conditions it works, what it costs, and ' +
			'where it breaks. ' + take(2) + 'Framing it that way separates the mechanism from the ' +
			'marketing: claims about ' + topicText +
			' should be judged by measurable behaviour, not by analogy.\n\n';
		out += '## How it works\n\n' + take(3) + 'Mechanically, ' + topicText +
			' decomposes into inputs, a transformation, and outputs whose quality can be checked ' +
			'independently. The useful mental model is a pipeline: each stage either preserves ' +
			'information, adds structure, or discards detail, and the discards are where most ' +
			'failures hide. Tracing one concrete example end to end usually reveals more than any ' +
			'summary statistic. ' + analogyFor(topicText) + '\n\n';
		if (hasSources) {
			out += '## Evidence and grounding\n\n' + take(4) +
				'Those are the load-bearing facts available here; anything beyond them would be ' +
				'speculation, so the analysis below stays conditional where the sources run out.\n\n';
		} else {
			out += '## Evidence and grounding\n\nNo sources were supplied or retrieved for this ' +
				'topic, so this section is deliberately a checklist rather than a claim set: what ' +
				'primary evidence exists, who measured it, on what scale, and what would falsify ' +
				'the optimistic reading? Treat any uncited number about this topic with suspicion ' +
				'until those questions have answers.\n\n';
		}
		out += '## Trade-offs and failure modes\n\n' + take(2) + 'Every approach to ' + topicText +
			' trades something away — speed against accuracy, generality against control, ' +
			'simplicity against ceiling. The failure modes worth planning for are the quiet ones: ' +
			'silent degradation, edge cases that only appear at scale, and incentives that reward ' +
			'looking correct over being correct. A design that names its trade-offs explicitly is ' +
			'usually more trustworthy than one that claims none.\n\n';
		out += '## Implications\n\n' + take(1) +
			'If the mechanism holds, the second-order effects matter more than the first: who ' +
			'gains leverage, what becomes cheap that was expensive, and which existing safeguards ' +
			'assumed the old cost structure. Those implications, not the headline capability, ' +
			'decide whether ' + topicText + ' is a tool, a platform, or a liability.\n\n';
		out += '## Conclusion\n\n' + titleFirst(topicText) +
			' rewards a conditional verdict: promising where its mechanism matches the problem, ' +
			'risky where it is stretched past its evidence. The next step is a small, measurable ' +
			'test — one concrete case, checked against ground truth — rather than a bigger argument.\n';
		var triples = [];
		allSources.forEach(function (d) { triples = triples.concat(parseTriples(d)); });
		if (triples.length >= 2)
			out += '\n## Connected facts\n\n' + verbalizeTriples(triples) + '\n';
		if (hasSources) {
			out += '\nSources: ' + allSources.length + ' grounding document(s)' +
				(kbUsed ? ' (incl. hand-checked local knowledge base)' : '') +
				', cited inline as [n].\n';
		} else {
			out += '\nGrounding note: composed as an analytic scaffold without retrieved ' +
				'sources; factual specifics were not invented.\n';
		}
		var urls = [];
		allSources.forEach(function (d) {
			d.split(/\s+/).forEach(function (w) {
				if (/^https?:\/\//.test(w)) urls.push(trimEndChars(w, '.,)'));
			});
		});
		if (urls.length) out += 'Web sources: ' + urls.join(' · ') + '\n';
		var revised = selfCritiqueRevise(out, allSources);
		var fact = checkFactuality(revised.text, allSources);
		var finalText = revised.text;
		if (fact.checked > 0)
			finalText += 'Factuality check: ' + fact.supported + '/' + fact.checked +
				' cited/numeric claim(s) supported by sources; self-critique quality ' +
				revised.critique.quality.toFixed(2) + '.\n';
		var conf = (hasSources ? 0.87 : 0.82) - (1 - revised.critique.quality) * 0.05;
		return { text: finalText, confidence: conf };
	}
	/* Code generation breadth (pseudo_longform.rs code_lang /
	 * code_templates / compose_code): 22 task templates x
	 * python/rust/javascript verbatim; other languages get the
	 * closest (Python) template with an honest note; unlisted
	 * tasks get an honest scaffold, not fake code. */
	function codeLang(q) {
		var l = lower(q);
		var pairs = [['python', 'python'], ['rust', 'rust'],
			['javascript', 'javascript'], ['typescript', 'typescript'],
			['go', 'golang'], ['java', 'java'], ['c++', 'c++'], ['c', ' in c ']];
		for (var i = 0; i < pairs.length; i++) {
			if (l.indexOf(pairs[i][1]) >= 0) return pairs[i][0];
		}
		if (l.indexOf(' in go') >= 0 || l.indexOf(' go ') >= 0) return 'go';
		return 'python';
	}
	/* [task keywords, python, rust, javascript] — Rust verbatim. */
	var CODE_TEMPLATES = [
		[["fibonacci"], "def fibonacci(n):\n    a, b = 0, 1\n    for _ in range(n):\n        a, b = b, a + b\n    return a\n", "fn fibonacci(n: u64) -> u64 {\n    let (mut a, mut b) = (0u64, 1u64);\n    for _ in 0..n { let t = a + b; a = b; b = t; }\n    a\n}\n", "function fibonacci(n){let a=0,b=1;for(let i=0;i<n;i++){[a,b]=[b,a+b];}return a;}\n"],
		[["factorial"], "def factorial(n):\n    r = 1\n    for i in range(2, n + 1):\n        r *= i\n    return r\n", "fn factorial(n: u64) -> u64 { (2..=n).product() }\n", "function factorial(n){let r=1;for(let i=2;i<=n;i++)r*=i;return r;}\n"],
		[["prime"], "def is_prime(n):\n    if n < 2: return False\n    i = 2\n    while i * i <= n:\n        if n % i == 0: return False\n        i += 1\n    return True\n", "fn is_prime(n: u64) -> bool {\n    if n < 2 { return false; }\n    let mut i = 2;\n    while i * i <= n { if n % i == 0 { return false; } i += 1; }\n    true\n}\n", "function isPrime(n){if(n<2)return false;for(let i=2;i*i<=n;i++)if(n%i===0)return false;return true;}\n"],
		[["palindrome"], "def is_palindrome(s):\n    t = ''.join(c.lower() for c in s if c.isalnum())\n    return t == t[::-1]\n", "fn is_palindrome(s: &str) -> bool {\n    let t: Vec<char> = s.chars().filter(|c| c.is_alphanumeric()).flat_map(|c| c.to_lowercase()).collect();\n    t.iter().eq(t.iter().rev())\n}\n", "function isPalindrome(s){const t=s.toLowerCase().replace(/[^a-z0-9]/g,'');return t===[...t].reverse().join('');}\n"],
		[["fizzbuzz"], "for i in range(1, 101):\n    print('FizzBuzz' if i % 15 == 0 else 'Fizz' if i % 3 == 0 else 'Buzz' if i % 5 == 0 else i)\n", "fn main() {\n    for i in 1..=100 {\n        match (i % 3, i % 5) {\n            (0, 0) => println!(\"FizzBuzz\"),\n            (0, _) => println!(\"Fizz\"),\n            (_, 0) => println!(\"Buzz\"),\n            _ => println!(\"{i}\"),\n        }\n    }\n}\n", "for(let i=1;i<=100;i++)console.log(i%15===0?'FizzBuzz':i%3===0?'Fizz':i%5===0?'Buzz':i);\n"],
		[["binary search"], "def binary_search(xs, target):\n    lo, hi = 0, len(xs) - 1\n    while lo <= hi:\n        mid = (lo + hi) // 2\n        if xs[mid] == target: return mid\n        if xs[mid] < target: lo = mid + 1\n        else: hi = mid - 1\n    return -1\n", "fn binary_search(xs: &[i64], target: i64) -> Option<usize> {\n    let (mut lo, mut hi) = (0usize, xs.len());\n    while lo < hi {\n        let mid = (lo + hi) / 2;\n        match xs[mid].cmp(&target) {\n            std::cmp::Ordering::Less => lo = mid + 1,\n            std::cmp::Ordering::Greater => hi = mid,\n            std::cmp::Ordering::Equal => return Some(mid),\n        }\n    }\n    None\n}\n", "function binarySearch(xs,target){let lo=0,hi=xs.length-1;while(lo<=hi){const m=(lo+hi)>>1;if(xs[m]===target)return m;xs[m]<target?lo=m+1:hi=m-1;}return -1;}\n"],
		[["quicksort", "quick sort"], "def quicksort(xs):\n    if len(xs) <= 1: return xs\n    p = xs[len(xs) // 2]\n    return quicksort([x for x in xs if x < p]) + [x for x in xs if x == p] + quicksort([x for x in xs if x > p])\n", "fn quicksort(xs: &mut [i64]) {\n    if xs.len() <= 1 { return; }\n    let pivot = xs[xs.len() / 2];\n    let mut i = 0;\n    for j in 0..xs.len() { if xs[j] < pivot { xs.swap(i, j); i += 1; } }\n    let (left, right) = xs.split_at_mut(i.max(1));\n    quicksort(left); quicksort(right);\n}\n", "function quicksort(xs){if(xs.length<=1)return xs;const p=xs[xs.length>>1];return[...quicksort(xs.filter(x=>x<p)),...xs.filter(x=>x===p),...quicksort(xs.filter(x=>x>p))];}\n"],
		[["breadth", "bfs"], "from collections import deque\ndef bfs(graph, start):\n    seen, order, q = {start}, [], deque([start])\n    while q:\n        node = q.popleft(); order.append(node)\n        for nxt in graph.get(node, []):\n            if nxt not in seen:\n                seen.add(nxt); q.append(nxt)\n    return order\n", "use std::collections::{HashMap, HashSet, VecDeque};\nfn bfs(graph: &HashMap<i64, Vec<i64>>, start: i64) -> Vec<i64> {\n    let (mut seen, mut order, mut q) = (HashSet::from([start]), Vec::new(), VecDeque::from([start]));\n    while let Some(node) = q.pop_front() {\n        order.push(node);\n        for &nxt in graph.get(&node).map(|v| &v[..]).unwrap_or(&[]) {\n            if seen.insert(nxt) { q.push_back(nxt); }\n        }\n    }\n    order\n}\n", "function bfs(graph,start){const seen=new Set([start]),order=[],q=[start];while(q.length){const n=q.shift();order.push(n);for(const x of graph[n]||[])if(!seen.has(x)){seen.add(x);q.push(x);}}return order;}\n"],
		[["lru", "cache"], "from collections import OrderedDict\nclass LRU:\n    def __init__(self, cap):\n        self.cap, self.d = cap, OrderedDict()\n    def get(self, k):\n        if k not in self.d: return None\n        self.d.move_to_end(k); return self.d[k]\n    def put(self, k, v):\n        self.d[k] = v; self.d.move_to_end(k)\n        if len(self.d) > self.cap: self.d.popitem(last=False)\n", "// Use the `lru` crate, or: HashMap + VecDeque order list.\nuse std::collections::{HashMap, VecDeque};\nstruct Lru<K, V> { cap: usize, map: HashMap<K, V>, order: VecDeque<K> }\n", "class LRU{constructor(cap){this.cap=cap;this.d=new Map();}get(k){if(!this.d.has(k))return undefined;const v=this.d.get(k);this.d.delete(k);this.d.set(k,v);return v;}put(k,v){this.d.delete(k);this.d.set(k,v);if(this.d.size>this.cap)this.d.delete(this.d.keys().next().value);}}\n"],
		[["debounce"], "import threading\ndef debounce(fn, wait):\n    timer = [None]\n    def wrapped(*args, **kw):\n        if timer[0]: timer[0].cancel()\n        timer[0] = threading.Timer(wait, fn, args, kw)\n        timer[0].start()\n    return wrapped\n", "// Debounce via a generation counter + delayed task on your runtime;\n// std-only sketch: spawn a thread that sleeps, then checks generation.\nuse std::sync::atomic::{AtomicU64, Ordering};\nstatic GEN: AtomicU64 = AtomicU64::new(0);\nfn debounce<F: FnOnce() + Send + 'static>(wait_ms: u64, f: F) {\n    let gen = GEN.fetch_add(1, Ordering::SeqCst) + 1;\n    std::thread::spawn(move || {\n        std::thread::sleep(std::time::Duration::from_millis(wait_ms));\n        if GEN.load(Ordering::SeqCst) == gen { f(); }\n    });\n}\n", "function debounce(fn,wait){let t;return(...a)=>{clearTimeout(t);t=setTimeout(()=>fn(...a),wait);};}\n"],
		[["reverse a string", "reverse string"], "def reverse_string(s):\n    return s[::-1]\n", "fn reverse_string(s: &str) -> String { s.chars().rev().collect() }\n", "function reverseString(s){return [...s].reverse().join('');}\n"],
		[["word count", "count words"], "from collections import Counter\ndef word_count(text):\n    return Counter(text.lower().split())\n", "use std::collections::HashMap;\nfn word_count(text: &str) -> HashMap<String, usize> {\n    let mut m = HashMap::new();\n    for w in text.to_lowercase().split_whitespace() { *m.entry(w.to_string()).or_insert(0) += 1; }\n    m\n}\n", "function wordCount(text){const m={};for(const w of text.toLowerCase().split(/\\s+/))m[w]=(m[w]||0)+1;return m;}\n"],
		[["merge sort", "mergesort"], "def merge_sort(xs):\n    if len(xs) <= 1: return xs\n    mid = len(xs) // 2\n    left, right = merge_sort(xs[:mid]), merge_sort(xs[mid:])\n    out, i, j = [], 0, 0\n    while i < len(left) and j < len(right):\n        if left[i] <= right[j]: out.append(left[i]); i += 1\n        else: out.append(right[j]); j += 1\n    return out + left[i:] + right[j:]\n", "fn merge_sort(xs: &[i64]) -> Vec<i64> {\n    if xs.len() <= 1 { return xs.to_vec(); }\n    let mid = xs.len() / 2;\n    let (left, right) = (merge_sort(&xs[..mid]), merge_sort(&xs[mid..]));\n    let (mut out, mut i, mut j) = (Vec::new(), 0, 0);\n    while i < left.len() && j < right.len() {\n        if left[i] <= right[j] { out.push(left[i]); i += 1; } else { out.push(right[j]); j += 1; }\n    }\n    out.extend_from_slice(&left[i..]); out.extend_from_slice(&right[j..]); out\n}\n", "function mergeSort(xs){if(xs.length<=1)return xs;const m=xs.length>>1,L=mergeSort(xs.slice(0,m)),R=mergeSort(xs.slice(m)),out=[];let i=0,j=0;while(i<L.length&&j<R.length)out.push(L[i]<=R[j]?L[i++]:R[j++]);return out.concat(L.slice(i),R.slice(j));}\n"],
		[["depth-first", "dfs"], "def dfs(graph, start):\n    seen, order, stack = set(), [], [start]\n    while stack:\n        node = stack.pop()\n        if node in seen: continue\n        seen.add(node); order.append(node)\n        stack.extend(graph.get(node, []))\n    return order\n", "use std::collections::{HashMap, HashSet};\nfn dfs(graph: &HashMap<i64, Vec<i64>>, start: i64) -> Vec<i64> {\n    let (mut seen, mut order, mut stack) = (HashSet::new(), Vec::new(), vec![start]);\n    while let Some(node) = stack.pop() {\n        if !seen.insert(node) { continue; }\n        order.push(node);\n        if let Some(ns) = graph.get(&node) { stack.extend(ns.iter().copied()); }\n    }\n    order\n}\n", "function dfs(graph,start){const seen=new Set(),order=[],stack=[start];while(stack.length){const n=stack.pop();if(seen.has(n))continue;seen.add(n);order.push(n);stack.push(...(graph[n]||[]));}return order;}\n"],
		[["dijkstra"], "import heapq\ndef dijkstra(graph, start):\n    dist = {start: 0}; pq = [(0, start)]\n    while pq:\n        d, node = heapq.heappop(pq)\n        if d > dist.get(node, float('inf')): continue\n        for nxt, w in graph.get(node, []):\n            nd = d + w\n            if nd < dist.get(nxt, float('inf')):\n                dist[nxt] = nd; heapq.heappush(pq, (nd, nxt))\n    return dist\n", "use std::collections::{BinaryHeap, HashMap};\nuse std::cmp::Reverse;\nfn dijkstra(graph: &HashMap<i64, Vec<(i64, i64)>>, start: i64) -> HashMap<i64, i64> {\n    let mut dist = HashMap::from([(start, 0)]);\n    let mut pq = BinaryHeap::from([Reverse((0, start))]);\n    while let Some(Reverse((d, node))) = pq.pop() {\n        if d > *dist.get(&node).unwrap_or(&i64::MAX) { continue; }\n        for &(nxt, w) in graph.get(&node).map(|v| &v[..]).unwrap_or(&[]) {\n            let nd = d + w;\n            if nd < *dist.get(&nxt).unwrap_or(&i64::MAX) {\n                dist.insert(nxt, nd); pq.push(Reverse((nd, nxt)));\n            }\n        }\n    }\n    dist\n}\n", "function dijkstra(graph,start){const dist={[start]:0},pq=[[0,start]];while(pq.length){pq.sort((a,b)=>a[0]-b[0]);const[d,n]=pq.shift();if(d>(dist[n]??Infinity))continue;for(const[x,w]of graph[n]||[]){const nd=d+w;if(nd<(dist[x]??Infinity)){dist[x]=nd;pq.push([nd,x]);}}}return dist;}\n"],
		[["two sum", "two-sum"], "def two_sum(xs, target):\n    seen = {}\n    for i, x in enumerate(xs):\n        if target - x in seen: return (seen[target - x], i)\n        seen[x] = i\n    return None\n", "use std::collections::HashMap;\nfn two_sum(xs: &[i64], target: i64) -> Option<(usize, usize)> {\n    let mut seen = HashMap::new();\n    for (i, &x) in xs.iter().enumerate() {\n        if let Some(&j) = seen.get(&(target - x)) { return Some((j, i)); }\n        seen.insert(x, i);\n    }\n    None\n}\n", "function twoSum(xs,target){const seen=new Map();for(let i=0;i<xs.length;i++){if(seen.has(target-xs[i]))return[seen.get(target-xs[i]),i];seen.set(xs[i],i);}return null;}\n"],
		[["anagram"], "from collections import Counter\ndef is_anagram(a, b):\n    return Counter(a.lower()) == Counter(b.lower())\n", "use std::collections::HashMap;\nfn is_anagram(a: &str, b: &str) -> bool {\n    let count = |s: &str| { let mut m = HashMap::new();\n        for c in s.to_lowercase().chars() { *m.entry(c).or_insert(0) += 1; } m };\n    count(a) == count(b)\n}\n", "function isAnagram(a,b){const norm=s=>[...s.toLowerCase()].sort().join('');return norm(a)===norm(b);}\n"],
		[["flatten"], "def flatten(xs):\n    out = []\n    for x in xs:\n        out.extend(flatten(x) if isinstance(x, list) else [x])\n    return out\n", "// Rust: use an explicit stack over a nested enum, or:\nfn flatten<T: Clone>(xss: &[Vec<T>]) -> Vec<T> {\n    xss.iter().flat_map(|xs| xs.iter().cloned()).collect()\n}\n", "function flatten(xs){return xs.flat(Infinity);}\n"],
		[["retry", "backoff"], "import time\ndef retry(fn, attempts=3, base=0.5):\n    for i in range(attempts):\n        try:\n            return fn()\n        except Exception:\n            if i == attempts - 1: raise\n            time.sleep(base * 2 ** i)\n", "fn retry<T, E, F: FnMut() -> Result<T, E>>(mut f: F, attempts: u32) -> Result<T, E> {\n    let mut delay = std::time::Duration::from_millis(500);\n    for i in 0..attempts {\n        match f() {\n            Ok(v) => return Ok(v),\n            Err(e) if i + 1 == attempts => return Err(e),\n            Err(_) => { std::thread::sleep(delay); delay *= 2; }\n        }\n    }\n    unreachable!()\n}\n", "async function retry(fn,attempts=3,base=500){for(let i=0;;i++){try{return await fn();}catch(e){if(i>=attempts-1)throw e;await new Promise(r=>setTimeout(r,base*2**i));}}}\n"],
		[["csv"], "import csv\ndef read_csv(path):\n    with open(path, newline='') as f:\n        return list(csv.DictReader(f))\n", "// std-only split (no quoted commas); use the `csv` crate for full RFC 4180.\nfn parse_csv(text: &str) -> Vec<Vec<String>> {\n    text.lines().map(|l| l.split(',').map(|s| s.trim().to_string()).collect()).collect()\n}\n", "function parseCsv(text){const[head,...rows]=text.trim().split('\\n');const keys=head.split(',');return rows.map(r=>Object.fromEntries(r.split(',').map((v,i)=>[keys[i],v])));}\n"],
		[["http server", "web server"], "from http.server import BaseHTTPRequestHandler, HTTPServer\nclass H(BaseHTTPRequestHandler):\n    def do_GET(self):\n        self.send_response(200); self.end_headers()\n        self.wfile.write(b'hello')\nHTTPServer(('127.0.0.1', 8080), H).serve_forever()\n", "// std-only minimal HTTP responder:\nuse std::io::Write;\nfn main() -> std::io::Result<()> {\n    let listener = std::net::TcpListener::bind(\"127.0.0.1:8080\")?;\n    for stream in listener.incoming() {\n        let mut s = stream?;\n        s.write_all(b\"HTTP/1.1 200 OK\\r\\nContent-Length: 5\\r\\n\\r\\nhello\")?;\n    }\n    Ok(())\n}\n", "const http=require('http');http.createServer((req,res)=>res.end('hello')).listen(8080);\n"],
		[["read a file", "read file"], "def read_file(path):\n    with open(path) as f:\n        return f.read()\n", "fn read_file(path: &str) -> std::io::Result<String> {\n    std::fs::read_to_string(path)\n}\n", "const fs=require('fs');function readFile(path){return fs.readFileSync(path,'utf8');}\n"],
	];
	/* composeCode(query): {text, confidence} or null (not a code
	 * request). Dispatcher mechanism is 'pseudo-codegen'. */
	function composeCode(query) {
		query = String(query == null ? '' : query);
		var l = lower(query);
		var isCode = ['write code', 'write a function', 'write a program',
			'implement', 'code for', 'function that', 'program that',
			'how do i code'].some(function (m) { return l.indexOf(m) >= 0; });
		if (!isCode) return null;
		var lang = codeLang(query);
		for (var i = 0; i < CODE_TEMPLATES.length; i++) {
			var entry = CODE_TEMPLATES[i];
			var hit = entry[0].some(function (k) { return l.indexOf(k) >= 0; });
			if (!hit) continue;
			var code, fence, note = '';
			if (lang === 'rust') { code = entry[2]; fence = 'rust'; }
			else if (lang === 'javascript' || lang === 'typescript') {
				code = entry[3]; fence = 'javascript';
			} else if (lang === 'python') { code = entry[1]; fence = 'python'; }
			else {
				code = entry[1]; fence = 'python';
				note = '\nNote: no exact ' + lang + ' template in the pseudo ' +
					'tier; Python version shown — the algorithm ports directly.\n';
			}
			return { text: '```' + fence + '\n' + code + '```' + note,
				confidence: 0.88 };
		}
		/* Generic scaffold for unlisted tasks: honest structure. */
		var task = topicAfter(query,
			['function that ', 'program that ', 'code for ', 'implement ']) ||
			'the requested task';
		return { text: 'No exact template for "' + task + '" in the pseudo ' +
			'tier yet. Scaffold (' + lang + '):\n\n' +
			'1. Parse/validate inputs; reject empty or out-of-range values ' +
			'explicitly.\n' +
			'2. Core loop over the data once (O(n)) unless the task forces ' +
			'otherwise; keep state in one obvious place.\n' +
			'3. Return the result; add a test with the smallest example, an ' +
			'empty input, and one edge case.\n\n' +
			'Give me the input/output shape and I can fill this in exactly, ' +
			'or escalate to a seeded expert for full generation.\n',
			confidence: 0.81 };
	}

	/* pseudo_fluency.rs answer(): paraphrase:/reword:/say this
	 * differently: via vary(0.8); compose from facts: a|b|c; ...;
	 * long-form "... about TOPIC based on:/sources:/using: TEXT"
	 * via extractive long_form(4 sections), declining with no
	 * sources rather than fabricating. */
	function fluencyAnswer(q, seedOrVoice) {
		var query = String(q == null ? '' : q);
		var voice = asVoice(seedOrVoice);
		var low = lower(query);
		var paraPats = ['paraphrase:', 'reword:', 'say this differently:',
			'say it differently:'];
		for (var i = 0; i < paraPats.length; i++) {
			if (low.indexOf(paraPats[i]) === 0) {
				var varied = vary(query.slice(paraPats[i].length).trim(), voice, 0.8);
				return varied ? { text: varied, confidence: 0.85,
					mechanism: 'pseudo-fluency' } : null;
			}
		}
		if (low.indexOf('compose from facts:') === 0) {
			var facts = query.slice('compose from facts:'.length).split(';')
				.map(function (triple) {
					var parts = triple.split('|').map(function (x) { return x.trim(); });
					return parts.length === 3
						? { subject: parts[0], predicate: parts[1], object: parts[2] }
						: null;
				}).filter(Boolean);
			var composed = composeFacts(facts, voice);
			return composed ? { text: composed, confidence: 0.9,
				mechanism: 'pseudo-fluency' } : null;
		}
		var wantsLong = ['essay', 'report', 'article', 'long-form', 'long form',
			'writeup', 'write-up'].some(function (w) { return low.indexOf(w) >= 0; });
		if (wantsLong) {
			var markers = ['based on:', 'sources:', 'using:'];
			for (var mi = 0; mi < markers.length; mi++) {
				var at = low.indexOf(markers[mi]);
				if (at < 0) continue;
				var head = query.slice(0, at);
				var body = query.slice(at + markers[mi].length).trim();
				var aboutAt = lower(head).lastIndexOf('about');
				var topicText = aboutAt >= 0
					? trimEndChars(head.slice(aboutAt + 5).trim(), '.,').trim() : '';
				if (!topicText) topicText = 'the topic';
				var lf = extractiveLongForm(topicText,
					[{ title: 'supplied text', text: body }], voice, 4);
				return lf ? { text: lf, confidence: 0.88,
					mechanism: 'pseudo-fluency' } : null;
			}
			return null; /* no sources: decline, do not fabricate */
		}
		return null;
	}
	/* composeLongForm(q, chunks): pseudo_longform dispatcher —
	 * multihop, codegen, story/poem, analogy, opinion, long-form; plain
	 * questions decline (null) unless chunks ground a topic. */
	function composeLongForm(q, chunks) {
		var query = String(q == null ? '' : q);
		var sources = chunkTexts(chunks);
		var l = lower(query);
		if (/^(paraphrase:|reword:|say this differently:|say it differently:|compose from facts:)/.test(l) ||
			/(based on:|using:)/.test(l)) {
			var fl = fluencyAnswer(query);
			if (fl) return fl;
		}
		if (l.indexOf('multi-hop') >= 0 || l.indexOf('multihop') >= 0 ||
			(parseTriples(query).length >= 2 && l.indexOf('?') >= 0)) {
			var mh = composeMultihop(query, sources);
			if (mh) return { text: mh.text, confidence: mh.confidence, mechanism: 'pseudo-multihop' };
		}
		var code = composeCode(query);
		if (code) return { text: code.text, confidence: code.confidence,
			mechanism: 'pseudo-codegen' };
		if (['write a story', 'write me a story', 'short story', 'write a scene', 'write a tale']
			.some(function (m) { return l.indexOf(m) >= 0; })) {
			var story = composeStory(query);
			return { text: story.text, confidence: story.confidence, mechanism: 'pseudo-creative-story' };
		}
		if (['write a poem', 'write me a poem', 'haiku', 'write a song']
			.some(function (m) { return l.indexOf(m) >= 0; })) {
			var poem = composePoem(query);
			return { text: poem.text, confidence: poem.confidence, mechanism: 'pseudo-creative-poem' };
		}
		if (l.indexOf('analogy') >= 0 || l.indexOf('metaphor for') >= 0) {
			var atopic = topicAfter(query, ['analogy for ', 'metaphor for ', 'analogy to explain ']) ||
				'the topic';
			return { text: analogyFor(atopic), confidence: 0.85, mechanism: 'pseudo-analogy' };
		}
		if (['should i ', 'should we ', 'what do you think', 'your opinion', 'pros and cons',
			'is it worth', 'better than'].some(function (m) { return l.indexOf(m) >= 0; })) {
			var opinion = composeOpinion(query);
			return { text: opinion.text, confidence: opinion.confidence, mechanism: 'pseudo-opinion-graph' };
		}
		var longform = ['write an essay', 'write a report', 'write an article', 'essay about',
			'report on', 'article about', 'explain in detail', 'in depth', 'long-form',
			'long form', 'detailed explanation', 'write about']
			.some(function (m) { return l.indexOf(m) >= 0; });
		if (longform || sources.length) {
			var all = sources.slice();
			var si = l.indexOf('sources:');
			if (si >= 0) all.push(query.slice(si + 8));
			var topicText = topicAfter(query, ['essay about ', 'report on ', 'article about ',
				'explain in detail ', 'explain ', 'write about ', 'about ']) ||
				(longform ? 'the requested topic' : cleanTopic(query));
			topicText = topicText.split(' sources:')[0];
			if (!topicText) return null;
			var composed = composeLongformTopic(topicText, all);
			return { text: composed.text, confidence: composed.confidence, mechanism: 'pseudo-longform' };
		}
		return null;
	}

	/* ============================================================
	 * pseudo_generation.rs — weighted PCFG + finite-state
	 * transducer generation. Bounded inputs/depth/search/output;
	 * weighted-order backtracking; fixed RNG seed = reproducible.
	 *   pcfg rng_seed=7 depth=8 start=S:
	 *   <S> -> 3: "Hello " <name> "!" | 1: "Hi " <name> "."
	 *   fst rng_seed=7 steps=6 start=ready accept=done:
	 *   ready -> greeting 3: "Hello "
	 * ============================================================ */
	var GEN_MAX_QUERY = 8 * 1024, GEN_MAX_OUTPUT = 2 * 1024, GEN_MAX_RULES = 128,
		GEN_MAX_ALTERNATIVES = 256, GEN_MAX_SYMBOLS = 64, GEN_MAX_TERMINAL = 512,
		GEN_MAX_DEPTH = 16, GEN_MAX_FST_STEPS = 32, GEN_MAX_FST_TRANSITIONS = 256,
		GEN_MAX_SEARCH_NODES = 4096;
	function validIdent(name) {
		return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && name.length <= 48;
	}
	function parseRef(text) {
		var m = String(text).trim().match(/^<\s*([^>]*?)\s*>$/);
		return m && validIdent(m[1]) ? m[1] : null;
	}
	function splitAlternatives(text) {
		var alternatives = [], quoted = false, escaped = false, start = 0;
		for (var i = 0; i < text.length; i++) {
			var ch = text[i];
			if (quoted) {
				if (escaped) escaped = false;
				else if (ch === '\\') escaped = true;
				else if (ch === '"') quoted = false;
			} else if (ch === '"') quoted = true;
			else if (ch === '|') {
				alternatives.push(text.slice(start, i).trim());
				start = i + 1;
			}
		}
		if (quoted || escaped) return null;
		alternatives.push(text.slice(start).trim());
		return alternatives.length && alternatives.every(Boolean) ? alternatives : null;
	}
	function parseQuoted(text) {
		if (text[0] !== '"') return null;
		var output = '', escaped = false;
		for (var i = 1; i < text.length; i++) {
			var ch = text[i];
			if (escaped) {
				var map = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\' };
				if (!(ch in map)) return null;
				output += map[ch];
				escaped = false;
			} else if (ch === '\\') escaped = true;
			else if (ch === '"') {
				if (utf8Len(output) > GEN_MAX_TERMINAL) return null;
				return [output, text.slice(i + 1)];
			} else {
				output += ch;
				if (utf8Len(output) > GEN_MAX_TERMINAL) return null;
			}
		}
		return null;
	}
	function optionalWeight(text) {
		var trimmed = String(text).replace(/^\s+/, '');
		var end = trimmed.search(/\s/);
		if (end < 0) end = trimmed.length;
		var token = trimmed.slice(0, end);
		if (/:$/.test(token)) {
			var digits = token.slice(0, -1);
			if (digits && /^\d+$/.test(digits)) {
				var weight = parseInt(digits, 10);
				if (weight === 0) return null;
				return [weight, trimmed.slice(end).replace(/^\s+/, '')];
			}
		}
		return [1, trimmed];
	}
	function parseSymbols(text) {
		var parsed = optionalWeight(text);
		if (!parsed) return null;
		var weight = parsed[0], rest = parsed[1], symbols = [];
		while (rest.replace(/^\s+/, '')) {
			rest = rest.replace(/^\s+/, '');
			var symbol, tail;
			if (rest[0] === '"') {
				var q = parseQuoted(rest);
				if (!q) return null;
				symbol = { terminal: q[0] }; tail = q[1];
			} else if (rest[0] === '<') {
				var end = rest.indexOf('>');
				if (end < 0) return null;
				var name = parseRef(rest.slice(0, end + 1));
				if (!name) return null;
				symbol = { nonterminal: name }; tail = rest.slice(end + 1);
			} else return null;
			symbols.push(symbol);
			if (symbols.length > GEN_MAX_SYMBOLS) return null;
			rest = tail;
		}
		return symbols.length ? [weight, symbols] : null;
	}
	function commandOptions(header, command) {
		var words = String(header).split(/\s+/).filter(Boolean);
		if (!words.length) return null;
		if (lower(words[0]) === 'generate') {
			if (!words[1] || lower(words[1]) !== command) return null;
			return words.slice(2);
		}
		return lower(words[0]) === command ? words.slice(1) : null;
	}
	function namedOptions(header, command) {
		var fields = commandOptions(header, command);
		if (!fields) return null;
		var options = [];
		for (var i = 0; i < fields.length;) {
			var field = fields[i];
			if (field.indexOf('--rng-seed=') === 0) {
				options.push(['rng_seed', field.slice(11)]); i += 1;
			} else if (field === '--rng-seed') {
				if (fields[i + 1] == null) return null;
				options.push(['rng_seed', fields[i + 1]]); i += 2;
			} else {
				var eq = field.indexOf('=');
				if (eq < 0) return null;
				options.push([field.slice(0, eq), field.slice(eq + 1)]); i += 1;
			}
		}
		return options;
	}
	function parseSeedValue(value) {
		return /^\d+$/.test(value) ? BigInt(value) & MASK64 : null;
	}
	function parsePcfg(header, body, query) {
		var start = 'S', depth = 8, rngSeed = hashSeed(query);
		var options = namedOptions(header, 'pcfg');
		if (!options) return null;
		for (var i = 0; i < options.length; i++) {
			var key = options[i][0], value = options[i][1];
			if (key === 'start' && validIdent(value)) start = value;
			else if (key === 'depth') {
				if (!/^\d+$/.test(value)) return null;
				depth = parseInt(value, 10);
				if (depth > GEN_MAX_DEPTH) return null;
			} else if (key === 'rng_seed') {
				rngSeed = parseSeedValue(value);
				if (rngSeed === null) return null;
			} else return null;
		}
		var rules = {}, alternativeCount = 0;
		var lines = String(body).split('\n');
		for (var li = 0; li < lines.length; li++) {
			var line = lines[li].trim();
			if (!line || line[0] === '#') continue;
			if (Object.keys(rules).length >= GEN_MAX_RULES) return null;
			var arrow = line.indexOf('->');
			if (arrow < 0) return null;
			var lhs = parseRef(line.slice(0, arrow).trim());
			if (!lhs) return null;
			var raws = splitAlternatives(line.slice(arrow + 2));
			if (!raws) return null;
			var alternatives = [];
			for (var ai = 0; ai < raws.length; ai++) {
				alternativeCount++;
				if (alternativeCount > GEN_MAX_ALTERNATIVES) return null;
				var parsed = parseSymbols(raws[ai]);
				if (!parsed) return null;
				alternatives.push({ weight: parsed[0], symbols: parsed[1] });
			}
			if (rules[lhs]) return null;
			rules[lhs] = alternatives;
		}
		if (!rules[start]) return null;
		var names = Object.keys(rules);
		for (var ni = 0; ni < names.length; ni++)
			for (var aj = 0; aj < rules[names[ni]].length; aj++)
				for (var sj = 0; sj < rules[names[ni]][aj].symbols.length; sj++) {
					var sym = rules[names[ni]][aj].symbols[sj];
					if (sym.nonterminal && !rules[sym.nonterminal]) return null;
				}
		return { grammar: { start: start, rules: rules }, depth: depth, rngSeed: rngSeed };
	}
	function weightedOrder(weights, rng) {
		var remaining = weights.map(function (_, i) { return i; }), order = [];
		while (remaining.length) {
			var total = remaining.reduce(function (a, i) { return a + weights[i]; }, 0);
			var pick = rng.below(total), selected = 0;
			for (var pos = 0; pos < remaining.length; pos++) {
				var weight = weights[remaining[pos]];
				if (pick < weight) { selected = pos; break; }
				pick -= weight;
			}
			order.push(remaining.splice(selected, 1)[0]);
		}
		return order;
	}
	function expandPcfg(name, depth, maxDepth, grammar, rng, state) {
		if (depth > maxDepth || state.nodes >= GEN_MAX_SEARCH_NODES) return false;
		state.nodes++;
		var alternatives = grammar.rules[name];
		if (!alternatives) return false;
		var weights = alternatives.map(function (a) { return a.weight; });
		var order = weightedOrder(weights, rng);
		for (var oi = 0; oi < order.length; oi++) {
			var checkpoint = state.output.length, success = true;
			var symbols = alternatives[order[oi]].symbols;
			for (var si = 0; si < symbols.length; si++) {
				if (symbols[si].terminal != null) {
					if (utf8Len(state.output) + utf8Len(symbols[si].terminal) > GEN_MAX_OUTPUT) {
						success = false; break;
					}
					state.output += symbols[si].terminal;
				} else if (!expandPcfg(symbols[si].nonterminal, depth + 1, maxDepth,
					grammar, rng, state)) {
					success = false; break;
				}
			}
			if (success) return true;
			state.output = state.output.slice(0, checkpoint);
		}
		return false;
	}
	function generatePcfg(grammar, depth, rngSeed) {
		var state = { nodes: 0, output: '' };
		if (!expandPcfg(grammar.start, 0, depth, grammar, new Rng(rngSeed), state)) return null;
		var text = state.output.trim();
		return text || null;
	}
	function parseFst(header, body, query) {
		var start = 'start', accepts = {}, steps = 8, rngSeed = hashSeed(query);
		var options = namedOptions(header, 'fst');
		if (!options) return null;
		for (var i = 0; i < options.length; i++) {
			var key = options[i][0], value = options[i][1];
			if (key === 'start' && validIdent(value)) start = value;
			else if (key === 'accept') {
				var states = value.split(',');
				for (var si = 0; si < states.length; si++) {
					if (!validIdent(states[si]) || accepts[states[si]]) return null;
					accepts[states[si]] = true;
				}
			} else if (key === 'steps') {
				if (!/^\d+$/.test(value)) return null;
				steps = parseInt(value, 10);
				if (steps === 0 || steps > GEN_MAX_FST_STEPS) return null;
			} else if (key === 'rng_seed') {
				rngSeed = parseSeedValue(value);
				if (rngSeed === null) return null;
			} else return null;
		}
		if (!Object.keys(accepts).length) return null;
		var edges = {}, count = 0;
		var lines = String(body).split('\n');
		for (var li = 0; li < lines.length; li++) {
			var line = lines[li].trim();
			if (!line || line[0] === '#') continue;
			count++;
			if (count > GEN_MAX_FST_TRANSITIONS) return null;
			var arrow = line.indexOf('->');
			if (arrow < 0) return null;
			var source = line.slice(0, arrow).trim();
			if (!validIdent(source)) return null;
			var rhs = line.slice(arrow + 2).replace(/^\s+/, '');
			var targetEnd = rhs.search(/\s/);
			if (targetEnd < 0) targetEnd = rhs.length;
			var target = rhs.slice(0, targetEnd);
			if (!validIdent(target)) return null;
			var weighted = optionalWeight(rhs.slice(targetEnd));
			if (!weighted) return null;
			var quoted = parseQuoted(weighted[1].replace(/^\s+/, ''));
			if (!quoted || quoted[1].trim()) return null;
			edges[source] = edges[source] || [];
			edges[source].push({ target: target, weight: weighted[0], output: quoted[0] });
		}
		if (!edges[start]) return null;
		return { fst: { start: start, accepts: accepts, steps: steps, edges: edges },
			rngSeed: rngSeed };
	}
	function walkFst(stateName, remainingSteps, fst, rng, state) {
		state.nodes++;
		if (state.nodes > GEN_MAX_SEARCH_NODES) return false;
		if (fst.accepts[stateName]) return state.output.trim().length > 0;
		if (remainingSteps === 0) return false;
		var transitions = fst.edges[stateName];
		if (!transitions) return false;
		var order = weightedOrder(transitions.map(function (t) { return t.weight; }), rng);
		for (var oi = 0; oi < order.length; oi++) {
			var transition = transitions[order[oi]];
			if (utf8Len(state.output) + utf8Len(transition.output) > GEN_MAX_OUTPUT) continue;
			var checkpoint = state.output.length;
			state.output += transition.output;
			if (walkFst(transition.target, remainingSteps - 1, fst, rng, state)) return true;
			state.output = state.output.slice(0, checkpoint);
		}
		return false;
	}
	function generateFst(fst, rngSeed) {
		var state = { nodes: 0, output: '' };
		if (!walkFst(fst.start, fst.steps, fst, new Rng(rngSeed), state)) return null;
		var text = state.output.trim();
		return text || null;
	}
	function generationAnswer(query) {
		query = String(query == null ? '' : query);
		if (utf8Len(query) > GEN_MAX_QUERY) return null;
		var trimmed = query.trim();
		var colon = trimmed.indexOf(':');
		if (colon < 0) return null;
		var header = trimmed.slice(0, colon), body = trimmed.slice(colon + 1);
		if (commandOptions(header, 'pcfg')) {
			var parsed = parsePcfg(header.trim(), body, query);
			if (!parsed) return null;
			var text = generatePcfg(parsed.grammar, parsed.depth, parsed.rngSeed);
			return text ? { text: text, confidence: 0.95, mechanism: 'pcfg-generation' } : null;
		}
		if (commandOptions(header, 'fst')) {
			var parsedFst = parseFst(header.trim(), body, query);
			if (!parsedFst) return null;
			var ftext = generateFst(parsedFst.fst, parsedFst.rngSeed);
			return ftext ? { text: ftext, confidence: 0.95, mechanism: 'finite-state-generation' } : null;
		}
		return null;
	}
	/* pcfgGenerate(seed): a full pcfg:/fst: request string runs the
	 * Rust dispatcher; a bare seed generates from a small built-in
	 * grammar deterministically. Returns {text,confidence,
	 * mechanism} or null. */
	var BUILTIN_PCFG =
		'<S> -> 3: "Hello " <name> "!" | 1: "Hi " <name> "." | 1: "Welcome, " <name> "."\n' +
		'<name> -> "Ada" | "Lin" | "Stanley" | "friend"';
	function pcfgGenerate(seed) {
		if (typeof seed === 'string' && /^\s*(generate\s+)?(pcfg|fst)\b/i.test(seed))
			return generationAnswer(seed);
		var numeric = typeof seed === 'number' ? seed : null;
		var rngSeed = numeric !== null ? toU64(numeric) : hashSeed(String(seed == null ? '' : seed));
		return generationAnswer('pcfg rng_seed=' + rngSeed.toString() + ' depth=8 start=S:\n' +
			BUILTIN_PCFG);
	}

	var api = {
		version: '0.1.0',
		/* required surface */
		routeIntent: routeIntent,
		classifyIntent: classifyIntent,
		sentiment: sentiment,
		topic: topic,
		composeLongForm: composeLongForm,
		vary: vary,
		markovGenerate: markovGenerate,
		pcfgGenerate: pcfgGenerate,
		critique: critique,
			answerConversational: answerConversational,
			/* natural_intent extras */
			INTENTS: INTENTS, ROUTE_MIN_CONF: ROUTE_MIN_CONF, ROUTE_MARGIN: ROUTE_MARGIN,
			ROUTE_EXPLANATION_CANDIDATE_LIMIT: ROUTE_EXPLANATION_CANDIDATE_LIMIT,
			explainRoute: explainRoute,
			routeCandidates: routeCandidates, declineReason: declineReason,
		isExplicitCodingRequest: isExplicitCodingRequest,
		/* conversational extras */
		detectTopic: detectTopic, crisisWording: crisisWording, ncd: ncd, lzLen: function (s) {
			return lzLen(new TextEncoder().encode(String(s)));
		},
		RetrievalDialogue: RetrievalDialogue, MarkovDialogue: MarkovDialogue,
		ConversationalEngine: ConversationalEngine,
		createConversationalEngine: function (persona) { return new ConversationalEngine(persona); },
		normalizePersona: normalizePersona,
		extractiveSummary: extractiveSummary, extractiveQa: extractiveQa,
		convParaphrase: convParaphrase, fluencyAnswer: fluencyAnswer,
		resetConversational: resetConversational,
		/* deepAnswer(q, engine?): deep layer only, on the shared
		 * engine (or a supplied one), with respond()'s preamble
		 * (turn/history/topic) so recap sees the current turn. */
		deepAnswer: function (q, engine) {
			var e = engine || sharedEngine ||
				(sharedEngine = new ConversationalEngine());
			q = String(q == null ? '' : q);
			e.state.turns++;
			e.state.userHistory.push(q);
			if (e.state.userHistory.length > 64) e.state.userHistory.shift();
			var n = convNorm(q);
			e.state.sentimentEma = 0.7 * e.state.sentimentEma +
				0.3 * sentiment(q);
			var detected = detectTopic(q);
			if (detected) e.pushTopic(detected);
			var deep = e.deepAnswer(q, n);
			return deep ? e.finish(deep) : null;
		},
		/* fluency extras */
		Voice: Voice, variations: variations, renderVariants: renderVariants,
		composeFacts: composeFacts, extractiveLongForm: extractiveLongForm,
		ConstrainedMarkov: ConstrainedMarkov, fuzzyIntent: fuzzyIntent,
		BUILTIN_INTENTS: BUILTIN_INTENTS, naturalness: naturalness,
		/* longform extras */
		argumentGraph: argumentGraph, composeOpinion: composeOpinion,
		parseTriples: parseTriples, multihopPath: multihopPath,
		composeMultihop: composeMultihop, verbalizeTriples: verbalizeTriples,
		analogyFor: analogyFor, kbGrounding: kbGrounding,
		rankDocuments: rankDocuments, selectGroundedSentences: selectGroundedSentences,
		checkFactuality: checkFactuality, revise: reviseText,
		selfCritiqueRevise: selfCritiqueRevise,
		composeStory: composeStory, composePoem: composePoem,
		composeCode: composeCode, codeLang: codeLang,
		CODE_TEMPLATES: CODE_TEMPLATES,
		/* generation extras */
		generationAnswer: generationAnswer,
		Rng: Rng, hashSeed: hashSeed,
	};
	global.StanPressAIFluency = api;
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
