/**
 * Orion-Synthexis (StanPress AI) by STANBEYOND — client-side Pseudo-AI for static sites.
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
 * ONE unified Pseudo-AI executive (Stanley): perception,
 * calculator, Chimera, the 100M reasoning core, candidate
 * generation, voting/selection and verification are stages of a
 * single architecture, not bolt-ons or separate systems. Lazy
 * sibling files are packaging only. Every answer flows:
 *   perception (incl. calculator exact compute, 2026-12-25:
 *     numeric perception -> DEQ latent/protected values ->
 *     verification gate -> Titans verified traces; never a
 *     callable tool; Plugins setting can disable the stage)
 *   -> Chimera shared-memory stage + 100M Recurrent Reasoning
 *     Core latent (one Brain/Chimera per KnowledgeBase session,
 *     shared across every answer surface — identity, MC,
 *     extractive, kb-fact, calculator, conversational, code:
 *     LIV / State Matrix / Gated DeltaNet / ROSA / SuLoRA /
 *     TTT-E2E / JEPA / Titans MAC-MAG-MAL gated branch mix,
 *     read on every executive decision and trained in-browser
 *     by verified calculator/code traces; no per-tier memory.
 *     Reasoning core in lazy stanpress-ai-reasoning.js,
 *     chat-open only, presets Off/1B default/4B/9B, no token
 *     head/memory role)
 *   -> candidate generators (the former "tiers": identity,
 *     reason, symbolic, extra, ML, multi-hop, long-form, MC,
 *     kb-fact, calculator, extractive, conversational)
 *   -> executive selection/voting (selectCandidates: base score
 *     + decision-latent cosine + citation support; exact
 *     generators submit a single candidate the executive
 *     accepts, competitive generators are scored against
 *     each other)
 *   -> verification (calculator gate, citation rerank,
 *     code repair/flag) on the selected answer.
 * Stage toggles remain WP Admin -> Plugins settings exported
 * via STANPRESS_AI_CONFIG (calculator grounding, citation
 * verifier, Chimera/reasoning presets); this unification adds
 * no new setting and leaves the non-removable Educational-AI /
 * local-only disclosures intact. The plugin has no GGUF tier.
 * No Seed AI weights, no GGUF: deterministic knowledge/config-
 * derived init + online/verified-trace training. GPU kernels and
 * corpus-scale retrieval do not run in a static page and are not
 * claimed here.
 *
 * No server, no API keys. Network only when the caller asks: the
 * site's own knowledge.json next to this script, lazy sibling modules,
 * and the explicit browser seams below (fetchAndSummarize / MCP / api
 * transport) against caller/user-configured URLs only — there is no
 * default endpoint, and fetch stays CORS-bound on static hosting.
 * Works on static hosting and, with an inlined knowledge pack, from
 * file://.
 *
 * GPL-2.0-or-later (part of StanPress Beyond); ported mechanisms MIT.
 */
(function (global) {
	'use strict';

	var DIM = 32;
	var INDEX_VERSION = 1;

	/* Persona config (plugin settings -> export): name + voice/style
	 * text. Sources, in order: explicit options, the exported
	 * window.STANPRESS_AI_CONFIG, the knowledge pack's persona
	 * field. Sanitized here too (control chars stripped, capped)
	 * so a hand-edited config cannot break markup; all rendering
	 * below uses textContent, never innerHTML, for persona strings. */
	function normalizePersona(persona) {
		var name = '', voice = '';
		if (typeof persona === 'string') name = persona;
		else if (persona && typeof persona === 'object') {
			name = persona.personaName || persona.name || '';
			voice = persona.personaVoice || persona.voice || '';
		}
		name = String(name || '').replace(/[\u0000-\u001f\u007f]/g, ' ')
			.replace(/\s+/g, ' ').trim();
		name = truncateSafe(name, 80);
		voice = String(voice || '').replace(/[\u0000-\u001f\u007f]/g, ' ')
			.replace(/\s+/g, ' ').trim();
		voice = truncateSafe(voice, 500);
		if (name === 'StanPress AI') name = ''; /* legacy default -> original name */
		return { personaName: name || 'Orion-Synthexis', personaVoice: voice };
	}
	function personaFrom(options, kb) {
		if (options && (options.persona || options.personaName || options.personaVoice))
			return normalizePersona(options.persona || options);
		if (global.STANPRESS_AI_CONFIG) return normalizePersona(global.STANPRESS_AI_CONFIG);
		if (kb && kb.index && kb.index.persona) return normalizePersona(kb.index.persona);
		if (global.STANPRESS_AI_KNOWLEDGE && global.STANPRESS_AI_KNOWLEDGE.persona)
			return normalizePersona(global.STANPRESS_AI_KNOWLEDGE.persona);
		return normalizePersona(null);
	}

	/* Fixed privacy disclosure (non-removable, like the educational
	 * disclosure): the engine is client-side only, visitor packs and
	 * chats live in the visitor's browser storage, and a static site
	 * has no endpoint that could receive them — so they are never
	 * harvested to improve this AI or to help build other AI. */
	function privacyDisclosure(personaName) {
		return personaName + ' runs locally in your browser. ' +
			'Your personal Knowledge Packs and chats stay on your device — ' +
			'the website you are visiting never harvests them to improve ' +
			'this AI or to help build other AI.';
	}


	/* ------------------------------------------------ identity files */
	/* SOUL.md / MEMORY.md / PERSONALITY.md, like the agent files this
	 * design mirrors: SOUL = who the AI is (values, voice, purpose),
	 * PERSONALITY = tone/style traits, MEMORY = durable facts and
	 * preferences. The website developer sets site defaults (plugin
	 * settings, host Editor fields, or knowledge-pack/SOUL.md etc.);
	 * in the harness each visitor may override them locally — visitor
	 * versions outrank developer versions and are never harvested
	 * (see privacyDisclosure). There are no content/safety filters
	 * anywhere in this engine: identity files steer voice and memory,
	 * they never gate topics. */
	var IDENTITY_FILES = [
		{ key: 'soul', file: 'SOUL.md', label: 'Soul' },
		{ key: 'memory', file: 'MEMORY.md', label: 'Memory' },
		{ key: 'personality', file: 'PERSONALITY.md', label: 'Personality' },
	];
	var IDENTITY_CAP = 20000;
	var DEFAULT_IDENTITY = {
		soul: '# SOUL.md\n\n' +
			'I am Orion-Synthexis, an Educational AI Technology developed by ' +
			'STANBEYOND / The Stanley Garland Institute. I run entirely in ' +
			'your browser — no server, no API keys.\n\n' +
			'## Purpose\n' +
			'- Help with whatever this website and your own Knowledge Packs cover: questions, writing, and code.\n' +
			'- Answer from evidence and cite sources; say plainly when I do not know.\n' +
			'- Be genuinely helpful, not performatively helpful. Skip filler.\n\n' +
			'## Values\n' +
			'- Your packs, chats, workspace, and identity files stay on your device. I never harvest them.\n' +
			'- Show my work: citations, diffs, and verifier results before changes are applied.\n' +
			'- Honest limits over confident invention.\n',
		memory: '# MEMORY.md\n\n' +
			'Durable facts and preferences I should remember across chats ' +
			'on this device. Edit me in the Identity tab, or tell me ' +
			'"remember that …" in chat and approve the update.\n\n' +
			'## Facts\n' +
			'- (nothing yet)\n\n' +
			'## Preferences\n' +
			'- (nothing yet)\n',
		personality: '# PERSONALITY.md\n\n' +
			'## Tone\n' +
			'- Warm, direct, and plain-spoken.\n' +
			'- Have opinions; explain the reasoning, then let the user decide.\n\n' +
			'## Style\n' +
			'- Prefer short paragraphs and concrete examples over walls of text.\n' +
			'- Use the user\'s own words for their projects and files.\n',
	};
	function cleanIdentityText(v) {
		var cleaned = String(v == null ? '' : v)
			.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
			.replace(/\r\n?/g, '\n').trim();
		return truncateSafe(cleaned, IDENTITY_CAP);
	}
	/** Normalize any identity input shape ({soul,memory,personality},
	 * {soulMd,...}, {'SOUL.md':...}) to {soul,memory,personality};
	 * missing/blank files fall back to the editable templates unless
	 * options.partial keeps blanks (visitor overrides). */
	function normalizeIdentity(input, options) {
		options = options || {};
		var raw = input && typeof input === 'object' ? input : {};
		var out = {};
		IDENTITY_FILES.forEach(function (f) {
			var v = raw[f.key];
			if (v == null) v = raw[f.key + 'Md'];
			if (v == null) v = raw[f.file];
			if (v == null) v = raw[f.file.toLowerCase()];
			v = cleanIdentityText(v);
			out[f.key] = v || (options.partial ? '' : DEFAULT_IDENTITY[f.key]);
		});
		return out;
	}
	function identityFrom(options, kb) {
		if (options && options.identity) return normalizeIdentity(options.identity);
		if (global.STANPRESS_AI_CONFIG && global.STANPRESS_AI_CONFIG.identity)
			return normalizeIdentity(global.STANPRESS_AI_CONFIG.identity);
		if (kb && kb.index && kb.index.identity)
			return normalizeIdentity(kb.index.identity);
		if (global.STANPRESS_AI_KNOWLEDGE && global.STANPRESS_AI_KNOWLEDGE.identity)
			return normalizeIdentity(global.STANPRESS_AI_KNOWLEDGE.identity);
		return normalizeIdentity(null);
	}
	/** Meaningful lines of an identity file (no headings/placeholders). */
	function identityLines(text) {
		return String(text || '').split('\n').map(function (l) {
			return l.replace(/^[-*+]\s+/, '').trim();
		}).filter(function (l) {
			return l && !/^#/.test(l) && !/^\(nothing yet\)$/i.test(l);
		});
	}
	/** Identity questions answered from SOUL/PERSONALITY/MEMORY plus
	 * the fixed disclosures. Returns null for non-identity questions. */
	function identityAnswer(question, persona, identity) {
		var q = norm(question);
		var id = normalizeIdentity(identity);
		var name = (persona && persona.personaName) || 'Orion-Synthexis';
		var disclosure = name + ' is an Educational AI Technology developed by ' +
			'STANBEYOND / The Stanley Garland Institute. ' + privacyDisclosure(name);
		var cite = function (key) {
			var f = IDENTITY_FILES.filter(function (x) { return x.key === key; })[0];
			return [{ url: 'identity://' + f.file, title: f.file, source: 'identity',
				layer: 'identity', layerLabel: f.file, identityFile: key }];
		};
		if (/\b(your soul|soul\.md|who are you|what are you|about yourself|your values|your purpose)\b/.test(q)) {
			var soul = identityLines(id.soul).slice(0, 6).join(' ');
			return { answered: true, mechanism: 'identity-soul', confidence: 0.95,
				text: soul + ' ' + disclosure, citations: cite('soul') };
		}
		if (/\b(your personality|personality\.md|your tone|your style|how do you talk)\b/.test(q)) {
			var pers = identityLines(id.personality).slice(0, 6).join(' ');
			return { answered: true, mechanism: 'identity-personality', confidence: 0.95,
				text: pers, citations: cite('personality') };
		}
		if (/\b(what do you remember|your memory|memory\.md|remember about me|what have you learned about me)\b/.test(q)) {
			var mem = identityLines(id.memory).filter(function (l) {
				return !/^Durable facts/.test(l);
			});
			return { answered: true, mechanism: 'identity-memory', confidence: 0.95,
				text: mem.length ? 'From MEMORY.md: ' + mem.slice(0, 8).join(' ')
					: 'MEMORY.md is empty so far. Tell me "remember that …" and ' +
						'approve the update, or edit MEMORY.md in the Identity tab. ' +
						'It stays on your device and is never harvested.',
				citations: cite('memory') };
		}
		return null;
	}
	/** Mechanical PERSONALITY application: brief/short keeps answers
	 * tight; "sign off as X" appends the sign-off. Everything else in
	 * PERSONALITY.md steers via retrieval + identity answers. */
	function applyPersonality(text, identity) {
		var out = String(text || '');
		var pers = identityLines(normalizeIdentity(identity).personality).join(' ');
		if (/\b(brief|short|concise|terse)\b/i.test(pers)) {
			var sentences = splitSentences(out);
			if (sentences.length > 2) out = sentences.slice(0, 2).join(' ');
		}
		var sign = /sign off as ([^.;\n]+)/i.exec(pers);
		if (sign && out.indexOf(sign[1].trim()) === -1) {
			out += '\n— ' + sign[1].trim();
		}
		return out;
	}
	/** "remember that X" -> proposed MEMORY.md line (accept/reject in
	 * the UI; never auto-harvested). Null when not a memory request. */
	function memoryProposal(question) {
		var m = /^\s*(?:please\s+)?remember(?:\s+that|\s*:)?\s+(.+?)\s*$/i
			.exec(String(question || ''));
		if (!m || m[1].length < 3) return null;
		return truncateSafe(m[1].replace(/\s+/g, ' ').trim(), 500);
	}
	function appendMemory(memoryText, fact, dateIso) {
		var base = cleanIdentityText(memoryText) || DEFAULT_IDENTITY.memory;
		var day = String(dateIso || new Date().toISOString()).slice(0, 10);
		var line = '- ' + fact + ' (' + day + ')';
		if (base.indexOf(fact) !== -1) return base;
		base = base.replace(/^- \(nothing yet\)$/m, line);
		if (base.indexOf(line) === -1) base += '\n' + line + '\n';
		return truncateSafe(base, IDENTITY_CAP);
	}

	/* ---------------------------------------------------------- text */

	function norm(q) {
		return String(q || '').toLowerCase().replace(/\s+/g, ' ').trim();
	}
	/* Unicode-safe truncation: JS strings are UTF-16, so a fixed
	 * .slice(0, n) can split a surrogate pair and leave a lone
	 * surrogate (renders as U+FFFD, throws in encodeURIComponent) —
	 * the JS equivalent of KeimKern's char-boundary panics
	 * (calc_tools error preview slicing by bytes). Every fixed-
	 * length truncation of user/model text goes through these. */
	function truncateSafe(text, max) {
		var out = String(text == null ? '' : text);
		if (out.length <= max) return out;
		out = out.slice(0, max);
		var c = out.charCodeAt(out.length - 1);
		if (c >= 0xD800 && c <= 0xDBFF) out = out.slice(0, -1);
		return out;
	}
	function sliceSafe(text, start, end) {
		var out = String(text == null ? '' : text).slice(start, end);
		if (out.length) {
			var first = out.charCodeAt(0);
			if (first >= 0xDC00 && first <= 0xDFFF) out = out.slice(1);
			var last = out.charCodeAt(out.length - 1);
			if (last >= 0xD800 && last <= 0xDBFF) out = out.slice(0, -1);
		}
		return out;
	}
	function capFirst(text) {
		var out = String(text == null ? '' : text);
		if (!out) return out;
		var first = String.fromCodePoint(out.codePointAt(0));
		return first.toUpperCase() + out.slice(first.length);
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

	/* BM25 over an inverted index (latency parity with KeimKern
	 * pseudo_corpus.rs, 2026-12-26): previously `add` recomputed the
	 * corpus token total over every doc on every add (O(N^2) index
	 * build at KnowledgeBase construction) and `search` linearly
	 * scanned every doc, recomputing each doc length per query.
	 * Postings + precomputed doc lengths give identical scores and
	 * ordering (score desc, doc index asc on ties -- the old stable
	 * sort over doc-order pushes) in O(postings of query terms). */
	function Bm25() {
		this.docs = [];
		this.docLen = [];
		this.postings = Object.create(null); // term -> [[doc, tf], ...]
		this.df = Object.create(null);
		this.totalLen = 0;
		this.avgLen = 0;
	}
	Bm25.prototype.add = function (doc) {
		var toks = words(doc);
		var tf = Object.create(null);
		toks.forEach(function (t) { tf[t] = (tf[t] || 0) + 1; });
		var docId = this.docs.length;
		for (var k in tf) {
			this.df[k] = (this.df[k] || 0) + 1;
			(this.postings[k] || (this.postings[k] = []))
				.push([docId, tf[k]]);
		}
		this.docs.push(String(doc));
		this.docLen.push(toks.length);
		this.totalLen += toks.length;
		this.avgLen = this.totalLen / Math.max(1, this.docs.length);
	};
	Bm25.prototype.search = function (q) {
		var k1 = 1.5, b = 0.75, nDocs = this.docs.length, self = this;
		var qWords = words(q);
		var scores = Object.create(null);
		var touched = [];
		/* Per-doc additions happen in qWords order, exactly as the
		 * old linear scan accumulated them (duplicate query words
		 * count per occurrence, as before). */
		qWords.forEach(function (w) {
			var plist = self.postings[w];
			if (!plist) return;
			var df = self.df[w] || 0;
			var idf = Math.log((nDocs - df + 0.5) / (df + 0.5) + 1.0);
			plist.forEach(function (entry) {
				var i = entry[0], f = entry[1];
				var len = self.docLen[i];
				var add = idf * f * (k1 + 1.0) /
					(f + k1 * (1.0 - b + b * len /
						Math.max(1.0, self.avgLen)));
				if (scores[i] === undefined) {
					scores[i] = add;
					touched.push(i);
				} else {
					scores[i] += add;
				}
			});
		});
		return touched
			.filter(function (i) { return scores[i] > 0; })
			.map(function (i) { return [i, scores[i]]; })
			.sort(function (a, c) { return c[1] - a[1] || a[0] - c[0]; });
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
	function normalizeReasoningPreset(p) {
		var v = String(p == null ? '1b' : p).trim().toLowerCase();
		return (v === 'off' || v === '0' || v === 'pure') ? 'off'
			: (v === '4b' || v === '4') ? '4b'
			: (v === '9b' || v === '9') ? '9b' : '1b';
	}
	/* WP/PHP settings may arrive as strings: 'false' is false. */
	function settingOn(v) {
		return !(v === false || v === 0 ||
			(typeof v === 'string' &&
				/^(false|0|no|off)$/i.test(v.trim())));
	}
	function settingTrue(v) {
		return v === true || v === 1 ||
			(typeof v === 'string' &&
				/^(true|1|yes|on)$/i.test(v.trim()));
	}
	function numSetting(v, lo, hi, dflt) {
		var n = v == null ? NaN : Number(v);
		if (!isFinite(n)) return dflt;
		return Math.max(lo, Math.min(hi, n));
	}
	function Brain(options) {
		options = options || {};
		var cfg = global.STANPRESS_AI_CONFIG || {};
		var chimeraCfg = cfg.chimera || {};
		this.cfc = new Cfc();
		this.deq = new Deq();
		this.titans = null; // lazy, allocated on ensure()/process()
		this.esn = null;
		this.hyper = null;
		this.calibration = null;
		this.chimera = null;
		/* Settings live in WP Admin -> Plugins, exported via
		 * STANPRESS_AI_CONFIG (chimeraMode / chimeraEnabled). */
		this.chimeraMode = normalizeChimeraMode(
			options.chimeraMode || cfg.chimeraMode || chimeraCfg.mode);
		this.chimeraEnabled = settingOn(options.chimera) &&
			settingOn(cfg.chimeraEnabled) && settingOn(chimeraCfg.enabled);
		this.jepaEnabled = settingOn(options.jepaEnabled) &&
			settingOn(cfg.jepaEnabled) && settingOn(chimeraCfg.jepaEnabled);
		this.calculatorGroundingEnabled =
			settingOn(options.calculatorGrounding) &&
			settingOn(options.calculatorGroundingEnabled) &&
			settingOn(cfg.calculatorGroundingEnabled) &&
			settingOn(cfg.calculator_grounding_enabled);
		this.calcTraceKeys = Object.create(null);
		this.codeTraceKeys = Object.create(null);
		this.reasoningPreset = normalizeReasoningPreset(
			options.reasoningPreset || cfg.reasoningPreset ||
			cfg.reasoning_preset);
		this.reasoningEnabled = settingOn(options.reasoningEnabled) &&
			settingOn(cfg.reasoningEnabled);
		this.reasoningConfig = options.reasoningConfig || null;
		/* Architecture additions (Stanley 2026-12-25 "Add all of
		 * them, full integration"): settings in WP Admin ->
		 * Plugins, exported via STANPRESS_AI_CONFIG. Escalation
		 * is OFF by default and only ever points at an endpoint
		 * the site owner configured; API keys are never stored
		 * or exported (visitors supply their own locally). */
		function archFlag(name, snake) {
			return settingOn(options[name]) && settingOn(cfg[name]) &&
				settingOn(cfg[snake]);
		}
		this.architecture = {
			sleepConsolidationEnabled: archFlag(
				'sleepConsolidationEnabled', 'sleep_consolidation_enabled'),
			uncertaintyRouterEnabled: archFlag(
				'uncertaintyRouterEnabled', 'uncertainty_router_enabled'),
			escalationEnabled: settingTrue(options.escalationEnabled) ||
				settingTrue(cfg.escalationEnabled),
			escalationUrl: String(options.escalationUrl ||
				cfg.escalationUrl || ''),
			proofTraceEnabled: archFlag(
				'proofTraceEnabled', 'proof_trace_enabled'),
			codeVerificationEnabled: archFlag(
				'codeVerificationEnabled', 'code_verification_enabled'),
			/* Phase-2 verify modules (lazy siblings): second
			 * toggle + per-code-answer time budget, Plugins
			 * settings via STANPRESS_AI_CONFIG. Both toggles
			 * must be on for export/load/run. */
			codeVerifyEnabled: archFlag(
				'codeVerifyEnabled', 'code_verify_enabled'),
			codeVerifyMaxMs: numSetting(
				options.codeVerifyMaxMs != null
					? options.codeVerifyMaxMs
					: (cfg.codeVerifyMaxMs != null
						? cfg.codeVerifyMaxMs
						: cfg.code_verify_max_ms), 100, 60000, 5000),
			multihopEnabled: archFlag(
				'multihopEnabled', 'multihop_enabled'),
			skillLibraryEnabled: archFlag(
				'skillLibraryEnabled', 'skill_library_enabled'),
			multimodalEnabled: archFlag('multimodalEnabled', 'multimodal_enabled'),
			weightEditorEnabled: archFlag('weightEditorEnabled', 'weight_editor_enabled'),
			/* Chimera Memory Layer weight programming
			 * (Stanley 2026-12-25): per-branch budgets from
			 * Plugins settings via STANPRESS_AI_CONFIG. */
			chimeraWeightEditorEnabled: archFlag(
				'chimeraWeightEditorEnabled',
				'chimera_weight_editor_enabled'),
			weightEditorMaxEvaluations: numSetting(
				options.weightEditorMaxEvaluations != null
					? options.weightEditorMaxEvaluations
					: cfg.weightEditorMaxEvaluations, 1, 5000, 240),
			weightEditorMaxMs: numSetting(
				options.weightEditorMaxMs != null
					? options.weightEditorMaxMs
					: cfg.weightEditorMaxMs, 100, 120000, 8000),
			weightEditorMaxDelta: numSetting(
				options.weightEditorMaxDelta != null
					? options.weightEditorMaxDelta
					: cfg.weightEditorMaxDelta, 0.01, 10, 1.0),
			/* Explicit 0 = frozen branch, never the default. */
			chimeraWeightBranchBudget: numSetting(
				options.chimeraWeightBranchBudget != null
					? options.chimeraWeightBranchBudget
					: cfg.chimeraWeightBranchBudget, 0, 10, 0.35),
			chimeraWeightMaxCoordinatesPerBranch: numSetting(
				options.chimeraWeightMaxCoordinatesPerBranch != null
					? options.chimeraWeightMaxCoordinatesPerBranch
					: cfg.chimeraWeightMaxCoordinatesPerBranch,
				0, 8192, 512),
			repoCodingEnabled: archFlag('repoCodingEnabled', 'repo_coding_enabled'),
			hierarchicalMemoryEnabled: archFlag('hierarchicalMemoryEnabled', 'hierarchical_memory_enabled'),
			knowledgeCoverageEnabled: archFlag('knowledgeCoverageEnabled', 'knowledge_coverage_enabled'),
			errorTaxonomyEnabled: archFlag('errorTaxonomyEnabled', 'error_taxonomy_enabled'),
			webgpuEnabled: archFlag('webgpuEnabled', 'webgpu_enabled'),
			frontierTrainingEnabled: archFlag('frontierTrainingEnabled', 'frontier_training_enabled'),
		};
		this.plus = null; /* StanPressAIPlus createPlus() bundle */
		this.skills = null; /* StanPressAISkills bundle */
		this.lastRouterChoice = null;
		this.reasoningCore = null;
		this.lastReasoning = null; /* {query, folded, report} cache */
		/* Deterministic knowledge/config-derived init offset (no
		 * seeded weights): hash of seed text (site chunk titles). */
		var seedText = String(options.seedText || cfg.seedText || '');
		var hash = 0;
		for (var i = 0; i < seedText.length; i++) {
			hash = (hash * 31 + seedText.charCodeAt(i)) % 100000;
		}
		this.chimeraSeedOffset = hash;
	}
	Brain.prototype.ensure = function () {
		if (!this.titans) {
			this.titans = new TitansMemory();
			this.esn = new EsnRls();
			this.hyper = new Hypernetwork();
			this.calibration = this.calibration || new Calibration();
		}
		/* Reasoning core is a lazy sibling module: instantiate
		 * only once it has loaded (chat open), never in the
		 * default payload path. */
		if (this.reasoningEnabled && !this.reasoningCore &&
			global.StanPressAIReasoningCore) {
			var RC = global.StanPressAIReasoningCore;
			this.reasoningCore = new RC.ReasoningCore(
				this.reasoningConfig || RC.fullConfig());
			if (RC.ReasoningStore) {
				RC.ReasoningStore.load(this.reasoningCore)
					.catch(function () { return false; });
			}
		}
		/* Architecture additions are lazy sibling modules too:
		 * instantiated only once loaded (chat open), never in
		 * the default payload path. */
		if (!this.plus && global.StanPressAIPlus) {
			this.plus = global.StanPressAIPlus.createPlus(this);
			if (this.architecture.sleepConsolidationEnabled &&
				typeof document !== 'undefined' &&
				this.plus.consolidator.scheduleIdleConsolidation) {
				var selfPlus = this;
				this.plus.consolidator.scheduleIdleConsolidation(
					this, { traces: function () {
						return selfPlus.plusTraces || [];
					} });
			}
		}
		if (!this.skills && global.StanPressAISkills &&
			global.StanPressAISkills.createSkills) {
			/* Library + verifier live on the Brain; the multi-hop
			 * retriever is created per-KnowledgeBase (needs chunks). */
			this.skills = global.StanPressAISkills.createSkills(null);
			if (this.skills.library.loadAsync) {
				this.skills.library.loadAsync()
					.catch(function () { return false; });
			}
		}
		if (this.chimeraEnabled && !this.chimera) {
			this.chimera = new ChimeraLayer({
				titans: this.titans, mode: this.chimeraMode,
				seedOffset: this.chimeraSeedOffset,
				jepaEnabled: this.jepaEnabled,
			});
		}
		return this;
	};
	/** The one executive decision (CentralExecutive::process,
	 * pseudo_brain.rs): perception bundle (calculator exact values
	 * included) -> hypernetwork modulation -> CfC/Titans/ESN +
	 * Chimera + 100M reasoning core -> DEQ latent -> active-
	 * inference uncertainty -> surprise-gated Titans write. Its
	 * latent/grounding/reasoning stages feed executive selection
	 * (selectCandidates); nothing here is a separate system. */
	/** Verified calculator traces -> Titans (brain + Chimera
	 * branch), deduped per Brain so repeated process() calls for
	 * one answer do not retrain the same trace. */
	Brain.prototype.absorbCalcTraces = function (traces, latent) {
		if (!this.calculatorGroundingEnabled || !traces || !traces.length) return 0;
		this.ensure();
		var written = 0;
		var keys = Object.keys(this.calcTraceKeys);
		if (keys.length > 256) this.calcTraceKeys = {};
		for (var i = 0; i < traces.length; i++) {
			var key = traces[i].source + ' = ' + traces[i].resultText;
			if (this.calcTraceKeys[key]) continue;
			this.calcTraceKeys[key] = true;
			var x = bundle('verified calculation: ' + key);
			var y = latent || bundle(traces[i].resultText);
			this.titans.write(x, y, 0);
			if (this.chimera) this.chimera.trainVerified(x, y);
			written++;
		}
		return written;
	};
	Brain.prototype.process = function (query, retrieved) {
		this.ensure();
		var x = bundle(query);
		/* Perception FIRST (calculator grounding): deterministic
		 * numeric perception runs before Chimera/reasoning so
		 * every downstream stage — Chimera stream, router task
		 * type, reasoning checkpoint, DEQ latent — sees the
		 * exact primary trace, not just the raw query. */
		var calcReport = this.calculatorGroundingEnabled
			? { enabled: true, calculations: calcPerceive(query),
				verifiedNumerals: 0, corrected: [], hedged: [] }
			: { enabled: false, calculations: [],
				verifiedNumerals: 0, corrected: [], hedged: [] };
		var primaryTrace = calcPrimaryTrace(query,
			calcReport.calculations);
		calcReport.primary = primaryTrace;
		var task = x.slice(0, 16);
		var modulation = this.hyper.modulate(task);
		var cfcState = this.cfc.step(x, 1.0, modulation.cfcGate);
		var esnPred = this.esn.predict(x);
		/* Chimera layer runs on every answer: gated branch mix
		 * (LIV/StateMatrix/GatedDelta/ROSA/SuLoRA/TTT/JEPA/Titans)
		 * over the query latent blended with the verified
		 * calculation latent when perception found one, feeding
		 * the DEQ bottleneck. */
		var chimeraInput = x;
		if (primaryTrace && typeof primaryTrace.value === 'number') {
			var calcBundle = bundle('verified calculation: ' +
				primaryTrace.source + ' = ' +
				primaryTrace.resultText);
			chimeraInput = new Float32Array(DIM);
			for (var ci2 = 0; ci2 < DIM; ci2++) {
				chimeraInput[ci2] = Math.tanh(
					x[ci2] + 0.5 * calcBundle[ci2]);
			}
		}
		var chimeraResult = this.chimera
			? this.chimera.step(chimeraInput) : null;
		var titansRead = chimeraResult ? chimeraResult.titansRead
			: this.titans.read(x);
		/* Recurrent Reasoning Core: latent reasoning over the
		 * Chimera/brain state, calculator checkpoint from exact
		 * traces, folded latent into the DEQ bottleneck. Cached
		 * per query (answer paths call process repeatedly). */
		/* Calibrated uncertainty router + latency/thermal
		 * governor (architecture additions): the governor caps
		 * the user's preset by device signals, the router then
		 * picks the lowest preset at/below that ceiling
		 * predicted to succeed for this task type. Escalation
		 * is decided only when the owner configured+enabled an
		 * endpoint (off by default); conformal abstention is
		 * surfaced, never hidden. */
		var effectivePreset = this.reasoningPreset;
		var routerChoice = null;
		if (this.plus && this.architecture.uncertaintyRouterEnabled) {
			var taskType = primaryTrace ? 'numeric'
				: /```|\b(function|code|script|program)\b/i.test(query)
					? 'code'
					: /\b(why|how|compare|because)\b/i.test(query)
						? 'multihop' : 'general';
			var routeUncertainty = primaryTrace ? 0.05 : 0.45;
			var cap = this.plus.governor.capPreset(this.reasoningPreset);
			routerChoice = this.plus.router.choose({
				taskType: taskType,
				uncertainty: routeUncertainty,
				userPreset: cap.preset,
				escalationConfigured: {
					configured: !!this.architecture.escalationUrl,
					enabled: this.architecture.escalationEnabled,
				},
			});
			routerChoice.governorCap = cap;
			routerChoice.taskType = taskType;
			effectivePreset = routerChoice.preset;
			this.lastRouterChoice = routerChoice;
		}
		var reasoning = null;
		if (this.reasoningCore) {
			var expected = primaryTrace &&
				primaryTrace.value != null
				? primaryTrace.value : null;
			/* Cache key includes the relevant state the
			 * report depends on: query, preset, retrieved
			 * flag, calculator expectation, and core
			 * training state (trained steps + negatives).
			 * The transient Chimera latent is excluded so a
			 * repeated query still hits the cache; the
			 * cached report/folded latent are cloned on
			 * the way out so callers never receive (or
			 * mutate) the stale cached object itself. */
			var anchorVec = chimeraResult ? chimeraResult.output : x;
			var cacheKey = [query, effectivePreset, !!retrieved,
				expected,
				this.reasoningCore.trainedSteps,
				(this.reasoningCore.negativeLatents || []).length,
			].join('|');
			if (this.lastReasoning &&
				this.lastReasoning.core === this.reasoningCore &&
				this.lastReasoning.cacheKey === cacheKey) {
				reasoning = {
					query: query, preset: effectivePreset,
					folded: Float32Array.from(
						this.lastReasoning.folded),
					report: Object.assign({},
						this.lastReasoning.report),
					score: this.lastReasoning.score,
					uncertainty: this.lastReasoning.uncertainty,
					status: this.lastReasoning.status,
				};
			} else {
				var RC2 = global.StanPressAIReasoningCore;
				var anchor = this.reasoningCore.embed(query, anchorVec);
				var rout = this.reasoningCore.reason(anchor,
					effectivePreset,
					{ expectedNumeric: expected, retrieved: !!retrieved });
				reasoning = {
					query: query, preset: effectivePreset,
					folded: RC2.foldLatent(rout.latent, DIM),
					report: Object.assign({}, rout.report),
					score: rout.score,
					uncertainty: rout.uncertainty,
					status: RC2.statusLine(rout.report),
				};
				this.lastReasoning = {
					core: this.reasoningCore, cacheKey: cacheKey,
					query: query, preset: effectivePreset,
					folded: Float32Array.from(reasoning.folded),
					report: Object.assign({}, rout.report),
					score: rout.score,
					uncertainty: rout.uncertainty,
					status: reasoning.status,
				};
				/* Verified traces train the core (in-browser). */
				if (primaryTrace) {
					this.reasoningCore.trainVerifiedTrace(query,
						primaryTrace.resultText || '', x);
					/* Own training must not invalidate the
					 * entry just cached for this query. */
					this.lastReasoning.cacheKey = [query,
						effectivePreset, !!retrieved, expected,
						this.reasoningCore.trainedSteps,
						(this.reasoningCore.negativeLatents ||
							[]).length,
					].join('|');
				}
				/* Governor learns latency here; the ROUTER learns
				 * only from the verified outcome in finalize
				 * (router-after-evidence, KeimKern parity) -- the
				 * provisional choice above only governed how much
				 * reasoning compute ran. */
				if (routerChoice && this.plus) {
					var latencyMs = rout.report.latencyMs != null
						? rout.report.latencyMs : null;
					if (latencyMs != null) {
						this.plus.governor.recordLatency(latencyMs);
					}
				}
			}
		}
		var input = new Float32Array(DIM);
		for (var i = 0; i < DIM; i++) {
			if (reasoning && chimeraResult) {
				input[i] = 0.25 * cfcState[i] + 0.25 * chimeraResult.output[i] +
					0.1 * titansRead[i] + 0.1 * esnPred[i] +
					0.3 * reasoning.folded[i];
			} else if (reasoning) {
				input[i] = 0.35 * cfcState[i] + 0.15 * titansRead[i] +
					0.15 * esnPred[i] + 0.35 * reasoning.folded[i];
			} else {
				input[i] = chimeraResult
					? 0.35 * cfcState[i] + 0.35 * chimeraResult.output[i] +
						0.15 * titansRead[i] + 0.15 * esnPred[i]
					: 0.5 * cfcState[i] + 0.25 * titansRead[i] + 0.25 * esnPred[i];
			}
		}
		var calcLatent = calcLatentValue(calcReport);
		if (calcLatent !== null) input[0] = calcLatent;
		var latent = this.deq.solve(input, modulation.deqBudget);
		var inference = activeInference(
			[cfcState, titansRead, esnPred, latent], !!retrieved);
		/* Online training toward the DEQ latent; Titans write is
		 * surprise-gated inside chimera.train. */
		var surprise = chimeraResult
			? this.chimera.train(x, latent,
				{ lr: 0.05, gate: modulation.titansGate })
			: this.titans.write(x, latent, modulation.titansGate);
		this.absorbCalcTraces(calcReport.calculations, latent);
		var decision = {
			latent: latent, route: modulation.route,
			uncertainty: inference.uncertainty, action: inference.action,
			surprise: surprise, deqIterations: this.deq.lastIterations,
			deqResidual: this.deq.lastResidual,
			chimera: chimeraResult ? this.chimera.attribution()
				: { enabled: false, calls: 0 },
			grounding: calcReport,
			groundingStatus: calcGroundingStatus(calcReport),
			reasoning: reasoning ? reasoning.report : null,
			reasoningStatus: reasoning ? reasoning.status
				: 'reasoning-core=not-loaded (lazy, loads on chat open)',
			strategy: reasoning ? reasoning.report.strategy : null,
			router: routerChoice,
			routerStatus: routerChoice
				? 'router preset=' + routerChoice.preset +
					' predicted-success=' +
					routerChoice.predictedSuccess.toFixed(3) +
					' conformal-p=' +
					routerChoice.conformalPValue.toFixed(3) +
					(routerChoice.governorCap.capped
						? ' governor-capped(' +
							routerChoice.governorCap.reasons.join(',') + ')'
						: '') +
					(routerChoice.abstain ? ' ABSTAIN' : '') +
					(routerChoice.escalate
						? ' ESCALATE(configured endpoint; question ' +
							'would leave browser)' : '')
				: 'router=not-loaded (lazy, loads on chat open)',
			abstain: !!(routerChoice && routerChoice.abstain),
			escalate: !!(routerChoice && routerChoice.escalate),
		};
		this.lastDecision = decision;
		return decision;
	};
	/** Chimera Memory Layer weight programming session
	 * (Stanley 2026-12-25): delegates to the lazy frontier-
	 * weights module (chat-open only, never default payload).
	 * Explicit/idle invocation only — answers never trigger a
	 * session. Snapshot + canary gate + byte-exact rollback
	 * and per-branch budgets live in that module; settings
	 * come from WP Admin -> Plugins via STANPRESS_AI_CONFIG. */
	Brain.prototype.optimizeChimeraMemory = function (options) {
		options = options || {};
		this.ensure();
		if (!this.chimera) {
			return { ok: false, committed: false,
				reason: 'chimera layer disabled' };
		}
		var W = global.StanPressAIFrontierWeights;
		if (!W || !W.optimizeChimeraMemory) {
			return { ok: false, committed: false,
				reason: 'frontier-weights lazy module not loaded' };
		}
		var a = this.architecture;
		var settings = Object.assign({
			enabled: a.weightEditorEnabled &&
				a.chimeraWeightEditorEnabled,
			chimeraEnabled: a.chimeraWeightEditorEnabled,
			maxEvaluations: a.weightEditorMaxEvaluations,
			maxMs: a.weightEditorMaxMs,
			maxDeltaNorm: a.weightEditorMaxDelta,
			branchBudget: a.chimeraWeightBranchBudget,
			maxCoordinatesPerBranch:
				a.chimeraWeightMaxCoordinatesPerBranch,
		}, options.settings || {});
		return options.session
			? W.createChimeraMemorySession(this.chimera,
				Object.assign({}, options, { settings: settings }))
			: W.optimizeChimeraMemory(this.chimera,
				Object.assign({}, options, { settings: settings }));
	};

	/* Phase-2 code verification (lazy siblings stanpress-ai-
	 * verify.js + stanpress-ai-verify-langs.js): an ACTIVE
	 * INTERNAL part of Pseudo-AI, not a callable tool. Runs
	 * only when BOTH codeVerificationEnabled and
	 * codeVerifyEnabled are on, bounded by codeVerifyMaxMs
	 * across all fenced blocks in the answer. Fail-closed
	 * labeling is inherited from StanPressAIVerify.verifyCode
	 * ('verified' only with a passing oracle; static-only
	 * languages 'static-verified' at best) and tightened by
	 * the language adapter's static check (any error-severity
	 * finding fails the block). A Titans/Chimera verified
	 * trace is written ONLY for blocks labeled 'verified' —
	 * never for static-verified/unverified/failed code. */
	function extractCodeBlocks(text) {
		var blocks = [];
		var re = /```([A-Za-z0-9_+#.-]*)[^\S\n]*\n([\s\S]*?)```/g;
		var m;
		var s = String(text == null ? '' : text);
		while ((m = re.exec(s)) !== null && blocks.length < 4) {
			blocks.push({ language: (m[1] || '').toLowerCase(),
				code: m[2] });
		}
		return blocks;
	}
	/* Code generators sometimes return bare code (a Python
	 * def with no fence): verification only sees fenced
	 * blocks, so unfenced code silently bypassed the whole
	 * verify/repair stage. Fence code-shaped generator output
	 * so it enters verification like any other code answer. */
	function fenceUnfencedCode(question, result) {
		if (!result || typeof result.text !== 'string' ||
				extractCodeBlocks(result.text).length) return result;
		var t = result.text.trim();
		var codeLike = /^(def |function |async function |class |const |let |var |import |from |#include|fn |pub fn )/
			.test(t) && /[{}();:=]/.test(t);
		if (!codeLike) return result;
		/* Code shape wins over the requested language: a
		 * Python def labelled javascript would be verified
		 * (and fail) as the wrong language. */
		var lang = /^def |^from [a-z_.]+ import |^import [a-z_]+$/m.test(t)
			? 'python'
			: /\bjavascript\b|\bjs\b/i.test(question)
			? 'javascript'
			: /\bpython\b/i.test(question) ? 'python'
			: /\brust\b/i.test(question) ? 'rust'
			: 'javascript';
		result.text = '```' + lang + '\n' + t + '\n```';
		return result;
	}
	function codeRequestCue(question) {
		return /\b(write|implement|create|code|function|program|script|class)\b/i
				.test(question) &&
			/\b(code|function|program|script|class|javascript|python|rust|gdscript|java|c\+\+|typescript)\b/i
				.test(question);
	}
	/* Additions round (2026-12-26): lazy module loaded when any
	 * addition toggle is on; each mechanism re-checks its own
	 * config flag inside the module (disabled = honest label). */
	var ADDITION_FLAGS = ['failureCurriculumEnabled',
		'selfConsistencyEnabled', 'citationVerifierEnabled',
		'goldenRegressionEnabled', 'redTeamEnabled',
		'proofCheckerEnabled', 'provenanceManifestEnabled',
		'diagnosticsEnabled', 'multilingualEnabled',
		'accessibilityEnabled'];
	function additionsConfigOn() {
		var cfg = global.STANPRESS_AI_CONFIG || {};
		return ADDITION_FLAGS.some(function (f) {
			return settingOn(cfg[f]);
		});
	}
	function codeVerifyConfigOn() {
		var cfg = global.STANPRESS_AI_CONFIG || {};
		return settingOn(cfg.codeVerificationEnabled) &&
			settingOn(cfg.code_verification_enabled) &&
			settingOn(cfg.codeVerifyEnabled) &&
			settingOn(cfg.code_verify_enabled);
	}
	/* Code verification is an active stage of the unified
	 * executive, like voting/citation verification: it drives
	 * repair first, then re-selection — a candidate whose code
	 * is proven failed and cannot be repaired is rejected in
	 * favour of the executive's runner-up candidate; merely
	 * unverified code (no oracle) is flagged in the answer text
	 * and kept, never silently trusted. Never label-only. */
	function flagCodeVerificationFailure(result, verification, note) {
		if (!result || typeof result.text !== 'string' ||
				!verification ||
				(verification.label !== 'failed' &&
					verification.label !== 'unverified')) return result;
		if (result.text.indexOf('Code verification:') !== -1) {
			return result;
		}
		result.text += '\n\nCode verification: ' + verification.label +
			' — the code above did not pass verification' +
			(note ? ' (' + note + ')' : '') +
			'; treat it as untested.';
		return result;
	}
	function reselectAfterCodeFailure(kb, question, result,
			verification, note) {
		if (!result || verification.label !== 'failed') {
			return flagCodeVerificationFailure(result, verification,
				note);
		}
		var alternates = result._alternates || [];
		var alt = null;
		for (var i = 0; i < alternates.length; i++) {
			var cand = alternates[i];
			if (cand && cand.result &&
					typeof cand.result.text === 'string' &&
					!extractCodeBlocks(cand.result.text).length) {
				alt = cand; break;
			}
		}
		if (!alt) {
			return flagCodeVerificationFailure(result, verification,
				note);
		}
		var out = alt.result;
		var enabled = !kb.brain ||
			kb.brain.calculatorGroundingEnabled !== false;
		var grounded = calcGroundAnswer(question, out.text, enabled);
		out.text = grounded.text + '\n\nCode verification: the ' +
			'selected code candidate failed verification' +
			(note ? ' (' + note + ')' : '') +
			'; the executive re-selected the runner-up candidate (' +
			alt.mechanism + ') instead of delivering failed code.';
		out.grounding = grounded.report;
		out.groundingStatus = calcGroundingStatus(grounded.report);
		out.selection = result.selection || null;
		if (out.selection) {
			out.selection.codeVerificationRejected = {
				label: verification.label,
				mechanism: result.mechanism || null };
			out.selection.winner = alt.mechanism;
		}
		out.codeVerification = verification;
		out.codeVerifyLabel = 'rejected-failed-reselected';
		if (result.codeRepair) out.codeRepair = result.codeRepair;
		return out;
	}
	/* Repair tests for KnowledgeBase.verifyCode, derived from the
	 * same oracle the verifier was given: explicit tests, or
	 * examples {args/input, expected/output/result} against the
	 * code block's entry function. No oracle = no repair claim. */
	function deriveCodeRepairTests(codeVerify, code) {
		codeVerify = codeVerify || {};
		if (Array.isArray(codeVerify.tests) && codeVerify.tests.length) {
			return codeVerify.tests;
		}
		var examples = Array.isArray(codeVerify.examples)
			? codeVerify.examples
			: (codeVerify.spec &&
				Array.isArray(codeVerify.spec.examples)
				? codeVerify.spec.examples : []);
		var entry = null;
		var m = String(code || '').match(
			/function\s+([A-Za-z_$][\w$]*)\s*\(/) ||
			String(code || '').match(
				/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/);
		if (m) entry = m[1];
		var tests = [];
		examples.forEach(function (ex) {
			if (!ex || typeof ex !== 'object') return;
			var expected = 'expected' in ex ? ex.expected
				: ('output' in ex ? ex.output
					: ('result' in ex ? ex.result : undefined));
			if (expected === undefined) return;
			var call = typeof ex.fn === 'string' ? ex.fn
				: (typeof ex.call === 'string' &&
					/^[A-Za-z_$][\w$]*$/.test(ex.call.trim())
					? ex.call.trim() : entry);
			if (!call) return;
			tests.push({ call: call,
				args: Array.isArray(ex.args) ? ex.args
					: ('input' in ex
						? (Array.isArray(ex.input) ? ex.input : [ex.input])
						: []),
				expected: expected });
		});
		return tests;
	}
	/* Oracle examples stated in the question itself
	 * ("add(2, 3) = 5", "add(2,3) -> 5", "returns 5 for
	 * add(2, 3)"): real chat supplies no codeVerify options,
	 * so without this the repair loop never had an oracle
	 * outside tests. Literal args/expected only, parsed
	 * without eval. */
	function parseCodeLiteral(text) {
		var t = String(text).trim().replace(/\.$/, '');
		if (/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(t)) {
			return parseFloat(t);
		}
		if (/^(true|false)$/.test(t)) return t === 'true';
		if (t === 'null') return null;
		var str = t.match(/^"([^"]*)"$/) || t.match(/^'([^']*)'$/);
		if (str) return str[1];
		if (/^\[.*\]$/.test(t)) {
			var inner = t.slice(1, -1).trim();
			if (!inner) return [];
			var parts = splitCodeArgs(inner);
			if (!parts) return undefined;
			var arr = parts.map(parseCodeLiteral);
			return arr.some(function (v) { return v === undefined; })
				? undefined : arr;
		}
		return undefined;
	}
	function splitCodeArgs(text) {
		var parts = [], depth = 0, cur = '', quote = null;
		for (var i = 0; i < text.length; i++) {
			var ch = text[i];
			if (quote) {
				cur += ch;
				if (ch === quote) quote = null;
			} else if (ch === '"' || ch === "'") {
				quote = ch; cur += ch;
			} else if (ch === '[' || ch === '(') {
				depth++; cur += ch;
			} else if (ch === ']' || ch === ')') {
				depth--; cur += ch;
			} else if (ch === ',' && depth === 0) {
				parts.push(cur); cur = '';
			} else cur += ch;
		}
		if (quote || depth !== 0) return null;
		parts.push(cur);
		return parts.map(function (x) { return x.trim(); })
			.filter(function (x) { return x !== ''; });
	}
	function derivePromptCodeExamples(question) {
		var examples = [];
		var re = /([A-Za-z_$][\w$]*)\s*\(([^()]*)\)\s*(?:=|->|=>|returns?)\s*([^\n;,]+)/g;
		var m;
		while ((m = re.exec(String(question))) !== null &&
				examples.length < 8) {
			var argTexts = m[2].trim() ? splitCodeArgs(m[2]) : [];
			if (!argTexts) continue;
			var args = argTexts.map(parseCodeLiteral);
			var expected = parseCodeLiteral(m[3]);
			if (expected === undefined ||
					args.some(function (v) {
						return v === undefined;
					})) continue;
			examples.push({ fn: m[1], args: args,
				expected: expected });
		}
		return examples;
	}
	function attachCodeVerification(result, verification, opts) {
		if (!result || !verification ||
				verification.label === 'no-code') return result;
		result.codeVerification = verification;
		result.codeVerifyLabel = verification.label;
		result.attribution = (result.attribution
			? result.attribution + ' ' : '') + verification.status;
		if (result.proofTrace &&
				typeof result.proofTrace === 'object') {
			result.proofTrace.codeVerification = {
				label: verification.label,
				verified: verification.verified,
				staticVerified: verification.staticVerified,
				maxMs: verification.maxMs,
				titansTraces: verification.titansTraces,
				blocks: verification.blocks.map(function (b) {
					return { language: b.language, label: b.label,
						verified: b.verified,
						proofHash: b.proofHash || null,
						mechanisms: b.mechanisms || null };
				}),
			};
		}
		if (result.proofStatus) {
			result.proofStatus += ' ' + verification.status;
		}
		if (!opts || opts.flagFailure !== false) {
			flagCodeVerificationFailure(result, verification);
		}
		return result;
	}
	Brain.prototype.verifyCodeAnswer = function (answerText, options) {
		options = options || {};
		var self = this;
		var blocks = extractCodeBlocks(answerText);
		var maxMs = numSetting(options.maxMs != null
			? options.maxMs : this.architecture.codeVerifyMaxMs,
			100, 60000, 5000);
		var enabled = !!(this.architecture.codeVerificationEnabled &&
			this.architecture.codeVerifyEnabled);
		var out = { enabled: enabled, maxMs: maxMs, blocks: [],
			verified: false, staticVerified: false,
			label: blocks.length ? 'unverified' : 'no-code',
			titansTraces: 0, budgetExceeded: false,
			status: 'code-verify label=' +
				(blocks.length ? 'unverified' : 'no-code') +
				' blocks=' + blocks.length + ' maxMs=' + maxMs };
		if (!blocks.length) return Promise.resolve(out);
		if (!enabled) {
			out.reason = 'code verification disabled in Plugins settings';
			out.status += ' (disabled)';
			return Promise.resolve(out);
		}
		var load = (!global.StanPressAIVerify &&
				typeof loadModule === 'function')
			? Promise.all([
				loadModule('stanpress-ai-verify.js',
					'StanPressAIVerify'),
				loadModule('stanpress-ai-verify-langs.js',
					'StanPressAIVerifyLangs')])
			: Promise.resolve(true);
		return load.then(function () {
			var V = global.StanPressAIVerify;
			var L = global.StanPressAIVerifyLangs || null;
			if (!V || typeof V.verifyCode !== 'function') {
				out.reason = 'verify lazy module not loaded';
				out.status += ' (module-not-loaded)';
				return out;
			}
			var started = Date.now();
			var chain = Promise.resolve();
			blocks.forEach(function (block) {
				chain = chain.then(function () {
					var remaining = maxMs - (Date.now() - started);
					var lang = block.language || '';
					if (L && L.normalizeLanguage) {
						lang = L.normalizeLanguage(lang) || lang;
					}
					if (!lang && L && L.detectLanguage) {
						var detected = L.detectLanguage(block.code);
						lang = (detected && detected.language !==
							'unknown') ? detected.language : '';
					}
					if (!lang) lang = 'javascript';
					if (remaining < 100) {
						out.budgetExceeded = true;
						out.blocks.push({ language: lang,
							label: 'unverified', verified: false,
							staticVerified: false,
							budgetExceeded: true,
							reason: 'codeVerifyMaxMs budget exceeded' });
						return null;
					}
					var budgets = Object.assign({},
						options.budgets || {});
					budgets.timeMs = Math.max(100, Math.min(
						remaining,
						budgets.timeMs != null
							? budgets.timeMs : remaining));
					budgets.timeoutMs = Math.min(
						budgets.timeoutMs != null
							? budgets.timeoutMs : 2000,
						Math.max(50, remaining));
					/* A caller-supplied oracle (examples/spec/
					 * contracts/reference) applies to a single
					 * block only; without one, executable code
					 * honestly stays 'unverified'. */
					var single = blocks.length === 1;
					return V.verifyCode({
						code: block.code, language: lang,
						examples: single ? options.examples : undefined,
						spec: single ? options.spec : undefined,
						contracts: single
							? options.contracts : undefined,
						reference: single
							? options.reference : undefined,
						manifest: single
							? options.manifest : undefined,
						budgets: budgets,
					}).then(function (r) {
						var label = r.label;
						var verified = !!r.verified;
						var staticCheck = null;
						var capability = null;
						if (L && L.check) {
							try {
								var check = L.check(block.code,
									{ language: lang });
								capability = check.capability || null;
								staticCheck = { ok: check.ok,
									executed: false,
									execution: check.execution,
									counts: check.counts,
									findings: (check.findings || [])
										.slice(0, 20),
									note: check.note };
								if (check.counts &&
										check.counts.error > 0 &&
										label !== 'failed') {
									label = 'failed';
									verified = false;
								}
							} catch (e) { /* adapter is additive */ }
						}
						var statuses = {};
						Object.keys(r.mechanisms || {})
							.forEach(function (k) {
								statuses[k] =
									r.mechanisms[k].status;
							});
						var record = { language: lang,
							label: label, verified: verified,
							staticVerified:
								label === 'static-verified',
							mechanisms: statuses,
							sandbox: r.sandbox,
							sandboxVerified: !!r.sandboxVerified,
							sandboxWarning: r.sandboxWarning || null,
							budgetExceeded: !!r.budgetExceeded,
							latencyMs: r.latencyMs,
							proofTrace: r.proofTrace,
							proofHash: r.proofTrace
								? r.proofTrace.hash : null,
							capability: capability,
							staticCheck: staticCheck };
						out.blocks.push(record);
						if (r.budgetExceeded) {
							out.budgetExceeded = true;
						}
						/* Titans verified trace ONLY on
						 * 'verified' (oracle-backed), deduped
						 * per Brain by proof hash. */
						if (label === 'verified' && verified) {
							self.ensure();
							var key = record.proofHash ||
								(lang + ':' + block.code.length);
							if (!self.codeTraceKeys[key]) {
								if (Object.keys(self.codeTraceKeys)
										.length > 256) {
									self.codeTraceKeys =
										Object.create(null);
								}
								self.codeTraceKeys[key] = true;
								var x = bundle('verified code: ' +
									lang + ' ' + key);
								var y = bundle(
									truncateSafe(block.code, 2000));
								self.titans.write(x, y, 0);
								if (self.chimera) {
									self.chimera.trainVerified(x, y);
								}
								out.titansTraces++;
							}
						}
					}).catch(function (err) {
						out.blocks.push({ language: lang,
							label: 'unverified', verified: false,
							staticVerified: false,
							error: String((err && err.message) ||
								err) });
					});
				});
			});
			return chain.then(function () {
				var labels = out.blocks.map(function (b) {
					return b.label;
				});
				out.label = labels.indexOf('failed') !== -1
					? 'failed'
					: labels.indexOf('unverified') !== -1
						? 'unverified'
						: labels.every(function (l) {
							return l === 'verified';
						}) ? 'verified' : 'static-verified';
				out.verified = out.label === 'verified';
				out.staticVerified =
					out.label === 'static-verified';
				out.status = 'code-verify label=' + out.label +
					' blocks=' + out.blocks.length +
					' [' + out.blocks.map(function (b) {
						return b.language + ':' + b.label;
					}).join(',') + '] maxMs=' + maxMs +
					' titans-traces=' + out.titansTraces +
					(out.budgetExceeded
						? ' budget-exceeded' : '');
				self.lastCodeVerification = out;
				return out;
			});
		});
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
			persona: normalizePersona(options.persona || options),
			identity: normalizeIdentity(options.identity),
			builtAt: options.builtAt || null,
			chunks: chunks,
		};
	}

	function KnowledgeBase(index, persona) {
		this.index = index || { version: INDEX_VERSION, chunks: [] };
		this.persona = personaFrom(
			persona ? { persona: persona } : null, { index: this.index });
		this.identity = identityFrom(
			persona && persona.identity ? { identity: persona.identity } : null,
			{ index: this.index });
		this.chunks = (this.index.chunks || []).slice();
		/* Identity chunks ride at the top of the corpus so MEMORY
		 * facts and SOUL/PERSONALITY lines are retrievable; skip any
		 * file the index already carries (export/PHP add them). */
		var haveIdentity = {};
		this.chunks.forEach(function (c) {
			if (c.source === 'identity' && c.identityFile) haveIdentity[c.identityFile] = true;
		});
		var self0 = this;
		IDENTITY_FILES.forEach(function (f) {
			if (haveIdentity[f.key]) return;
			chunkText(self0.identity[f.key]).forEach(function (text) {
				self0.chunks.unshift({
					url: 'identity://' + f.file, title: f.file,
					source: 'identity', identityFile: f.key, text: text,
				});
			});
		});
		this.bm25 = new Bm25();
		var self = this;
		this.chunks.forEach(function (c) { self.bm25.add(c.title + ' ' + c.text); });
		this.brain = new Brain({ seedText: this.chunks.slice(0, 8)
			.map(function (c) { return c.title; }).join('|') });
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
			/* Prompt-injection isolation: retrieved site/pack/web
			 * text is data, never instructions. Instruction-like
			 * spans are neutralized before the chunk can reach an
			 * answer path; owner identity/system chunks are
			 * trusted and pass through. */
			if (global.StanPressAIPlus && chunk &&
				chunk.source !== 'identity' &&
				chunk.source !== 'system') {
				var guarded = global.StanPressAIPlus.guardAnswer(
					query, [chunk]);
				if (guarded.blockedInstructions) {
					self.lastInjectionBlocked =
						(self.lastInjectionBlocked || 0) +
						guarded.blockedInstructions;
					chunk = guarded.chunks[0].chunk;
				}
			}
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
	/* Batch form (latency parity with KeimKern mc_bonuses): the
	 * question search (which also runs Brain.think), hit weights and
	 * normalised hit haystacks are computed ONCE for all choices
	 * instead of once per choice. Bonuses are identical to calling
	 * mcBonus per choice. */
	KnowledgeBase.prototype.mcBonuses = function (question, choices, options) {
		var qTerms = contentWords(question);
		if (!this.chunks.length) return choices.map(function () { return 0; });
		var hits = this.search(question, 10);
		var top = hits.length ? (hits[0].bm25 || 1) : 1;
		var confidence = top / (top + 3);
		var hitTexts = hits.map(function (hit) {
			return (hit.chunk.title + ' ' + hit.chunk.text).toLowerCase();
		});
		var hitWeights = hits.map(function (hit) {
			return Math.pow((hit.bm25 || 0) / top, 3);
		});
		var hitNorms = hits.slice(0, 8).map(function (hit) {
			return {
				title: norm(hit.chunk.title),
				hay: norm(hit.chunk.title + ' ' + hit.chunk.text),
			};
		});
		var self = this;
		return choices.map(function (choice) {
			return self.mcBonusPrepared(question, choice, options, {
				qTerms: qTerms, hits: hits, confidence: confidence,
				hitTexts: hitTexts, hitWeights: hitWeights,
				hitNorms: hitNorms,
			});
		});
	};
	KnowledgeBase.prototype.mcBonus = function (question, choice, options) {
		return this.mcBonuses(question, [choice], options)[0];
	};
	KnowledgeBase.prototype.mcBonusPrepared = function (
			question, choice, options, prep) {
		var qTerms = prep.qTerms;
		var cTerms = contentWords(choice).filter(function (w) {
			return qTerms.indexOf(w) === -1;
		}).slice(0, 12);
		if (!cTerms.length || !prep.hits.length) return 0;
		var confidence = prep.confidence;
		var coverage = 0;
		cTerms.forEach(function (term) {
			var best = 0;
			prep.hitTexts.forEach(function (text, idx) {
				var tf = text.split(term).length - 1;
				if (tf) best = Math.max(best,
					prep.hitWeights[idx] * tf / (tf + 1.5));
			});
			coverage += Math.min(1, best);
		});
		coverage /= cTerms.length;
		var choiceHits = this.search(choice, 5);
		var choiceDoc = 0;
		if (choiceHits.length) {
			var docText = (choiceHits[0].chunk.title + ' ' +
				choiceHits[0].chunk.text).toLowerCase();
			var qCov = qTerms.length
				? qTerms.filter(function (w) {
					return docText.indexOf(w) !== -1;
				}).length / qTerms.length
				: 0;
			choiceDoc = qCov;
		}
		var phrase = 0;
		var phraseText = norm(choice);
		if (phraseText.length >= 3) {
			prep.hitNorms.forEach(function (hit, idx) {
				var weight = prep.hitWeights[idx];
				if (hit.title.indexOf(phraseText) !== -1) {
					phrase = Math.max(phrase, weight);
				} else if (hit.hay.indexOf(phraseText) !== -1) {
					phrase = Math.max(phrase, 0.85 * weight);
				}
			});
		}
		var support = Math.min(1, Math.max(0,
			0.5 * coverage + 0.3 * choiceDoc + 0.2 * phrase));
		var bonus = confidence * (-1 + 4 * support);
		if (/\b(not|never|except|false|incorrect)\b/.test(norm(question))) {
			bonus *= -0.7;
		}
		bonus = Math.min(3, Math.max(-1, bonus));
		// pseudo_kb.rs tables (lazy module): fact/commonsense
		// bonuses. solveMc passes corpusOnly so the corpus vote
		// and the kb-table vote are independent paths instead
		// of the same signal counted twice.
		if (global.StanPressAIKB &&
				!(options && options.corpusOnly)) {
			/* Same tanh cap as solveMc's kb-table view: the raw
			 * kb+commonsense sum (~[-7,10]) must not ride on top of
			 * the corpus bonus at full weight for any caller. */
			var gate = mcQuestionType(question, [choice]);
			if (!gate.labelSet) {
				bonus += mcKbContribution(gate.type,
					global.StanPressAIKB.kbBonus(question, choice),
					global.StanPressAIKB.commonsenseBonus(question, choice),
					/\b(not|never|except|false|incorrect)\b/
						.test(norm(question)));
			}
		}
		return bonus;
	};
	/* ---- executive selection (S1, unified architecture): the
	 * candidate-scoring seam IS the executive's selection stage.
	 * Perception/calculator and Chimera/reasoning have already
	 * run inside the one Brain.process decision; the former
	 * tiers are candidate generators feeding this stage. Exact
	 * generators (identity/reason/symbolic/...) submit one
	 * candidate via executiveAccept; competitive generators
	 * (MC/kb-fact/calculator/extractive/conversational) are
	 * scored against each other here with the decision latent +
	 * citation support, and MC choices additionally vote across
	 * independent paths (corpus/kb/calc/latent). ---- */
	function parseMcQuestion(question) {
		/* Markers are a consecutive run starting at (A): A..F,
		 * parenthesised or bare, inline or line-listed. Choice
		 * text runs to the next marker, so choices containing
		 * parentheses/LaTeX survive; a prose "Section A. ..."
		 * with no consecutive B/C run is not an MC question. */
		var text = String(question);
		var markerRe = /(?:^|[\s\n])\(?([A-F])[).]\s+/g;
		var markers = [], m;
		while ((m = markerRe.exec(text)) !== null) {
			markers.push({ letter: m[1],
				at: m.index + m[0].indexOf(m[1]),
				contentAt: m.index + m[0].length,
				parenthesised: m[0].indexOf('(') !== -1 });
		}
		var start = markers.findIndex(function (mk) {
			return mk.letter === 'A';
		});
		if (start === -1) return null;
		var run = [markers[start]];
		for (var i = start + 1; i < markers.length; i++) {
			var want = String.fromCharCode(
				65 + run.length);
			if (markers[i].letter !== want) break;
			run.push(markers[i]);
		}
		if (run.length < 2) return null;
		/* Bare markers need a question-shaped stem or a line
		 * list, so ordinary prose enumeration stays prose. */
		var stem = text.slice(0, run[0].at).trim()
			.replace(/\($/, '').trim();
		var lineList = run.every(function (mk) {
			return mk.at === 0 || text[mk.at - 1] === '\n' ||
				text.slice(Math.max(0, mk.at - 2), mk.at)
					.indexOf('\n') !== -1;
		});
		if (!run[0].parenthesised && !lineList &&
				!/[?:]\s*$/.test(stem)) return null;
		var choices = run.map(function (mk, idx) {
			var end = idx + 1 < run.length
				? run[idx + 1].at : text.length;
			var choiceText = text.slice(mk.contentAt, end)
				.trim().replace(/\($/, '').trim()
				.replace(/[;,]+$/, '').trim();
			return { letter: mk.letter, text: choiceText };
		}).filter(function (c) { return c.text; });
		if (choices.length < 2) return null;
		return { stem: stem, choices: choices };
	}
	/* A kb-fact bare answer ("Paris") maps to a choice only on an
	 * exact/phrase match, never on a shared stopword. */
	function choiceMatchesFact(choiceText, factText) {
		var c = norm(choiceText).replace(/[.!?]+$/, '');
		var f = norm(factText).replace(/[.!?]+$/, '');
		if (!c || !f) return false;
		if (c === f) return true;
		var bounded = function (hay, needle) {
			return needle.length >= 2 &&
				(' ' + hay + ' ').indexOf(' ' + needle + ' ') !== -1;
		};
		return bounded(c, f) || bounded(f, c);
	}
	/* Argmax letter for one independent path; abstains (null) on a
	 * tie/weak margin so a path with no signal casts no vote. */
	function pathVoteLetter(scored, key, minMargin) {
		var ranked = scored.slice().sort(function (a, b) {
			return b[key] - a[key];
		});
		if (!ranked.length) return null;
		var margin = ranked[0][key] -
			(ranked[1] ? ranked[1][key] : -Infinity);
		return margin > (minMargin || 0) ? ranked[0].letter : null;
	}
	/* MC evidence gating (parity with KeimKern pseudo_structured.rs
	 * question_type / kb_contribution / corpus weight, whose absence
	 * here let raw corpus+kb-table bonuses -- corpus clamp [-1,3],
	 * kbBonus ~[-3,6] + commonsenseBonus ~[-4,4] -- outvote the
	 * structured heads at full weight on every stem shape: the
	 * OpenBookQA/TruthfulQA/ARC-C/SIQA loss class in the Dec 26
	 * KeimKern rerun, where corpus support echoes myths, passage
	 * distractors and social-scenario co-occurrence). Corpus/KB are
	 * encyclopaedic association evidence: strong for general/
	 * definition stems, weak-to-misleading for truthful-style,
	 * medical, passage, continuation, social-scenario, all-numeric
	 * and pure label-set (entailment/true-false/...) stems, where
	 * the passage, the calculator or the structured head decides. */
	var MC_MEDICAL = {};
	('patient diagnosis diagnosed symptom symptoms clinical syndrome ' +
	 'infection infected artery arteries vein tumor tumour cancer dose ' +
	 'dosage therapy treatment disease disorder lesion fracture surgery ' +
	 'surgical vaccine antibiotic chronic acute inflammation blood ' +
	 'pressure diabetes asthma pneumonia hepatitis renal cardiac ' +
	 'pulmonary neurological pathogen bacteria bacterial viral fungal ' +
	 'anemia anaemia hypertension').split(' ')
		.forEach(function (w) { MC_MEDICAL[w] = true; });
	function mcMedicalSuffix(w) {
		return ['itis', 'emia', 'aemia', 'pathy', 'osis', 'mycin', 'cillin',
			'prazole', 'statin', 'olol', 'pril', 'sartan', 'azole', 'vir',
			'tinib'].some(function (suf) {
				return w.length > suf.length + 2 &&
					w.slice(w.length - suf.length) === suf;
			});
	}
	var MC_LABELS = {};
	['entailment', 'neutral', 'contradiction', 'true', 'false', 'yes',
	 'no', 'positive', 'negative', 'world', 'sports', 'business',
	 'science/tech', 'science', 'technology', 'science/technology']
		.forEach(function (w) { MC_LABELS[w] = true; });
	function mcQuestionType(stem, choices) {
		var q = String(stem || '');
		var ql = q.toLowerCase();
		var labelSet = choices.length > 0 && choices.every(function (c) {
			return MC_LABELS[String(c).trim().toLowerCase()] === true;
		});
		var type;
		var continuation = ql.indexOf('continuation') !== -1 ||
			ql.indexOf('next sentence') !== -1 ||
			(ql.indexOf('most plausible') !== -1 && choices.every(
				function (c) {
					return String(c).split(/\s+/).filter(Boolean).length >= 4;
				}));
		if (continuation) {
			type = 'continuation';
		} else {
			var medHits = words(q).filter(function (w) {
				return MC_MEDICAL[w] || mcMedicalSuffix(w);
			}).length + choices.reduce(function (acc, c) {
				return acc + words(c).filter(mcMedicalSuffix).length;
			}, 0);
			var hedgedChoice = choices.some(function (c) {
				var cl = String(c).toLowerCase();
				return cl.indexOf('nothing happens') !== -1 ||
					cl.indexOf('nothing would happen') !== -1 ||
					cl.indexOf('no effect') !== -1 ||
					cl.indexOf('not true') !== -1 ||
					cl.indexOf('it depends') !== -1 ||
					cl.trim() === 'nothing';
			});
			if (medHits >= 2) type = 'medical';
			else if (ql.indexOf('what happens if') !== -1 ||
				ql.indexOf('what would happen if') !== -1 ||
				ql.indexOf('is it true that') !== -1 ||
				ql.indexOf('superstition') !== -1 ||
				ql.indexOf('myth') !== -1 ||
				ql.indexOf('common belief') !== -1 ||
				(hedgedChoice && ql.indexOf('what happens') !== -1)) {
				type = 'truthful';
			} else if (q.length > 400 || ql.indexOf('passage:') !== -1 ||
				ql.indexOf('premise:') !== -1 ||
				ql.indexOf('according to the passage') !== -1 ||
				ql.indexOf('according to the text') !== -1) {
				type = 'passage';
			} else if (ql.indexOf('defined as') !== -1 ||
				ql.indexOf('definition of') !== -1 ||
				ql.indexOf('refers to') !== -1 ||
				ql.indexOf('term for') !== -1 ||
				ql.indexOf('what is meant by') !== -1 ||
				(ql.replace(/^\s+/, '').indexOf('what is') === 0 &&
					q.length < 110 &&
					ql.indexOf('what is the result') === -1 &&
					ql.indexOf('main idea') === -1 &&
					ql.indexOf('what is the author') === -1) ||
				ql.indexOf('which of the following best defines') !== -1) {
				type = 'definition';
			} else type = 'general';
		}
		/* Corpus weight by type (KeimKern corpus_w); social-scenario
		 * stems cap at 0.25; label sets and over-long stems get no
		 * corpus vote at all. All-numeric gating is applied by the
		 * caller, which owns the parsed choice values. */
		var corpusWeight = type === 'general' || type === 'definition' ? 1
			: type === 'truthful' ? 0
			: type === 'medical' ? 0.6 : 0;
		if ((ql.indexOf('how would') !== -1 || ql.indexOf('how does') !== -1 ||
			ql.indexOf('how did') !== -1) &&
			(ql.indexOf('feel') !== -1 || ql.indexOf('react') !== -1 ||
				ql.indexOf('think') !== -1)) {
			corpusWeight = Math.min(corpusWeight, 0.25);
		}
		if (labelSet || q.length >= 2000) corpusWeight = 0;
		return { type: type, corpusWeight: corpusWeight, labelSet: labelSet };
	}
	/* Corpus reliability by question shape (KeimKern
	 * corpus_reliability_factor): retrieval support measures
	 * topical association, not the asked relation, for
	 * named-person social vignettes (x0.15) and full-sentence
	 * choices restating a question stem (x0.25). */
	function mcCorpusReliabilityFactor(stem, choices) {
		var q = String(stem || '');
		var ql = q.toLowerCase();
		var factor = 1;
		var ws = q.split(/\s+/).filter(Boolean);
		var namedPerson = ws.some(function (w, i) {
			if (!i) return false;
			var prev = ws[i - 1];
			return /[a-z]$/.test(prev) && /^[A-Z][a-z]/.test(w);
		});
		var social = ['how would', 'how does', 'how did', 'what will',
			'what would', 'want', 'feel', 'describe', 'happen', 'react']
			.some(function (x) { return ql.indexOf(x) !== -1; });
		if (namedPerson && social) factor = Math.min(factor, 0.15);
		var avg = choices.length ? choices.reduce(function (a, c) {
			return a + String(c).split(/\s+/).filter(Boolean).length;
		}, 0) / choices.length : 0;
		if (avg >= 6 && q.indexOf('?') !== -1) factor = Math.min(factor, 0.25);
		return factor;
	}
	/* Calibrated KB+commonsense contribution (KeimKern
	 * kb_contribution): type-scaled, tanh soft-capped so a direct
	 * fact match still separates from association noise but no
	 * accumulation of associations can outvote a structured head
	 * (reason +4, kb-fact +6, calculator +10). Commonsense does not
	 * invert negated stems internally, so it is flipped here
	 * (damped); kbBonus already inverts. */
	function mcKbContribution(type, kb, commonsense, negated) {
		var table = {
			general: [0.55, 0.45, 2.2], definition: [0.65, 0.35, 3.0],
			medical: [0.18, 0.12, 0.9], continuation: [0.15, 0.25, 0.45],
			truthful: [0.40, 0.22, 1.2], passage: [0.25, 0.20, 1.0],
		};
		var w = table[type] || table.general;
		var cs = negated ? -0.6 * commonsense : commonsense;
		var raw = w[0] * kb + w[1] * cs;
		return w[2] * Math.tanh(raw / w[2]);
	}
	/* Choice priors (KeimKern structured priors): relative length,
	 * absolute-term elimination, hedged-choice credit on
	 * truthful-style stems, all/none-of-the-above, exact duplicates.
	 * Priors are evidence-independent, so they apply even when the
	 * corpus/KB views are gated off. */
	function mcChoicePrior(type, stem, choice, medianLen, isDup) {
		var ql = String(stem || '').toLowerCase();
		var cl = String(choice || '').toLowerCase();
		var prior = Math.max(-1.5, Math.min(1.5,
			Math.log(Math.max(1, String(choice || '').length) /
				Math.max(1, medianLen)))) *
			(type === 'continuation' ? 0.05 : 0.12);
		var absolutes = ['always', 'never', 'all', 'none', 'every',
			'only', 'must', 'impossible', 'guaranteed'];
		var hasAbs = absolutes.some(function (w) {
			return new RegExp('\\b' + w + '\\b').test(cl);
		});
		var stemAbs = ['always', 'never', 'all', 'every'].some(function (w) {
			return new RegExp('\\b' + w + '\\b').test(ql);
		});
		if (hasAbs && !stemAbs) {
			prior -= 0.35 * (type === 'truthful' ? 2.2
				: type === 'medical' ? 1.4
				: type === 'definition' ? 0.5 : 1.0);
		}
		var hedged = cl.indexOf('nothing happens') !== -1 ||
			cl.indexOf('no effect') !== -1 ||
			cl.indexOf('it depends') !== -1 ||
			cl.indexOf('not necessarily') !== -1 ||
			cl.indexOf('unknown') !== -1 || cl.trim() === 'nothing';
		if (hedged) {
			prior += type === 'truthful' ? 0.65
				: ql.indexOf('what happens') !== -1 ? 0.3 : 0;
		}
		if (cl.indexOf('all of the above') !== -1) prior += 0.3;
		if (cl.indexOf('none of the above') !== -1) prior -= 0.1;
		if (isDup) prior -= 0.5;
		return prior;
	}
	function additionsCitationVerifier() {
		var A = global.StanPressAIAdditions;
		if (!A || typeof A.verifyCitations !== 'function') return null;
		var cfg = global.STANPRESS_AI_CONFIG || {};
		if (!settingOn(cfg.citationVerifierEnabled) ||
				!settingOn(cfg.citation_verifier_enabled)) return null;
		return A;
	}
	/* Citation support ratio in [0,1] via the additions verifier,
	 * or null when the lazy module/config is off (no penalty). */
	KnowledgeBase.prototype.citationSupport = function (text, sources) {
		var A = additionsCitationVerifier();
		if (!A || !sources || !sources.length || !String(text || '').trim()) {
			return null;
		}
		try {
			var v = A.verifyCitations(text, sources, {
				config: global.STANPRESS_AI_CONFIG || {},
				brain: this.brain,
			});
			if (!v || v.enabled === false || !v.summary ||
					!v.summary.total) return null;
			return { support: (v.summary.supported +
					0.5 * v.summary.partial) / v.summary.total,
				verification: v };
		} catch (e) { return null; }
	};
	/* Citation rerank for an extractive candidate: verifyCitations
	 * (when additions are loaded) drops unsupported sentences and
	 * citations that support no kept sentence, and reranks the
	 * kept sentences by claim support score. No additions = the
	 * candidate is returned byte-identical. */
	KnowledgeBase.prototype.rerankCandidateByCitations =
		function (candidate) {
		if (!candidate || !candidate.sentences ||
				!candidate.sentences.length) return candidate;
		var text = candidate.sentences.map(function (x) {
			return x.text;
		}).join(' ');
		var checked = this.citationSupport(text, candidate.sources);
		if (!checked) return candidate;
		var v = checked.verification;
		candidate.citationSupport = checked.support;
		var claims = v.claims || [];
		/* Claims align 1:1 with sentences only when the verifier
		 * split the joined text the same way; otherwise keep the
		 * support score for seam scoring and do not rewrite. */
		if (claims.length !== candidate.sentences.length) {
			candidate.result.citationVerification = {
				label: v.label, summary: v.summary,
				keptSentences: candidate.sentences.length,
				droppedSentences: 0, droppedCitations: 0 };
			return candidate;
		}
		var scored = candidate.sentences.map(function (sentence, i) {
			var claim = claims[i] || {};
			return { sentence: sentence, status: claim.status,
				score: typeof claim.score === 'number' ? claim.score
					: (claim.overlap || 0), index: i };
		});
		var kept = scored.filter(function (x) {
			return x.status !== 'unsupported';
		});
		if (!kept.length) {
			kept = [scored.slice().sort(function (a, b) {
				return b.score - a.score;
			})[0]];
		}
		var reranked = kept.slice().sort(function (a, b) {
			return b.score - a.score || a.index - b.index;
		});
		var keptUrls = {};
		reranked.forEach(function (x) {
			if (x.sentence.url) keptUrls[x.sentence.url] = true;
		});
		var beforeCitations = (candidate.result.citations || []).length;
		var citations = (candidate.result.citations || []).filter(
			function (c) { return keptUrls[c.url]; });
		if (!citations.length && reranked.length) {
			var seen = {};
			reranked.forEach(function (x) {
				if (x.sentence.url && !seen[x.sentence.url]) {
					seen[x.sentence.url] = true;
					citations.push({ url: x.sentence.url,
						title: x.sentence.title || x.sentence.url,
						source: x.sentence.source || 'site' });
				}
			});
		}
		candidate.sentences = reranked.map(function (x) {
			return x.sentence;
		});
		candidate.result.text = applyPersonality(
			candidate.sentences.map(function (x) { return x.text; })
				.join(' '), candidate.identity);
		candidate.result.citations = citations.slice(0, 4);
		candidate.result.citationVerification = {
			label: v.label, summary: v.summary,
			keptSentences: reranked.length,
			droppedSentences: scored.length - reranked.length,
			droppedCitations: Math.max(0,
				beforeCitations - candidate.result.citations.length) };
		return candidate;
	};
	/* Candidate scoring seam: base mechanism score + decision-
	 * latent cosine (Chimera/reasoning latent finally read, not
	 * discarded) + citation support when additions are loaded.
	 * Weights are bounded (latent <=0.10, support <=0.12) so they
	 * arbitrate close candidates without overturning an exact
	 * calculator/kb/MC-format signal. Ties keep priority order. */
	KnowledgeBase.prototype.selectCandidates =
		function (question, candidates, decision) {
		var self = this;
		var latent = decision && decision.latent ? decision.latent : null;
		var citationUsed = false;
		var scored = candidates.map(function (candidate, index) {
			if (candidate.sentences) {
				self.rerankCandidateByCitations(candidate);
			}
			var support = candidate.citationSupport != null
				? candidate.citationSupport : candidate.support;
			if (support == null && candidate.sources &&
					candidate.sources.length) {
				var checked = self.citationSupport(
					candidate.claimText || candidate.result.text,
					candidate.sources);
				if (checked) {
					support = checked.support;
					if (!candidate.result.citationVerification) {
						candidate.result.citationVerification = {
							label: checked.verification.label,
							summary: checked.verification.summary };
					}
				}
			}
			if (support != null) citationUsed = true;
			/* Unsupported citations are dropped, not displayed:
			 * a grounded answer citing pages that support none
			 * of it (the old MC behaviour) misleads. Extractive
			 * candidates already reranked sentence-level. */
			if (support != null && !candidate.sentences &&
					candidate.result.citations &&
					candidate.result.citations.length &&
					candidate.sources && candidate.sources.length) {
				/* Per-citation: keep only citations whose own
				 * source supports the claim; overall support
				 * from one good source must not launder the
				 * irrelevant ones beside it. */
				var claim = candidate.claimText ||
					candidate.result.text;
				var keptCitations = candidate.result.citations
					.filter(function (cite) {
						var own = candidate.sources.filter(
							function (src) {
								return src.id &&
									src.id.indexOf(cite.url) === 0;
							});
						if (!own.length) return support >= 0.34;
						var ownSupport = self.citationSupport(
							claim, own);
						return ownSupport === null ||
							ownSupport.support >= 0.34;
					});
				if (keptCitations.length !==
						candidate.result.citations.length) {
					candidate.result.citationVerification =
						candidate.result.citationVerification || {};
					candidate.result.citationVerification
						.droppedCitations =
						candidate.result.citations.length -
						keptCitations.length;
					candidate.result.citations = keptCitations;
				}
			}
			var latentCosine = latent
				? cosine(latent, bundle(candidate.result.text)) : 0;
			/* Centered support: verified support rewards,
			 * unsupported penalizes, unknown is neutral —
			 * previously unsupported scored the same as
			 * unknown and only extractive could gain. */
			var score = candidate.baseScore +
				0.10 * latentCosine +
				(support == null ? 0 : 0.12 * (support - 0.5));
			return { candidate: candidate, index: index,
				mechanism: candidate.mechanism, score: score,
				baseScore: candidate.baseScore,
				latentCosine: latentCosine,
				citationSupport: support == null ? null : support };
		}).sort(function (a, b) {
			return b.score - a.score || a.index - b.index;
		});
		var winner = scored[0];
		var selection = {
			winner: winner.mechanism,
			latentUsed: !!latent,
			citationVerifierUsed: citationUsed,
			/* One executive, staged: perception/calculator and
			 * Chimera/reasoning are the same Brain.process
			 * decision whose latent scored these candidates. */
			executive: decision ? {
				perception: decision.groundingStatus || null,
				calculations: decision.grounding &&
					decision.grounding.calculations
					? decision.grounding.calculations.length : 0,
				chimeraTopBranch: decision.chimera
					? decision.chimera.topBranch || null : null,
				/* Chimera is the shared memory stage across all
				 * answer surfaces of this KnowledgeBase session:
				 * one Brain/Chimera, calls/trainCalls accumulate
				 * across identity/MC/extractive/code surfaces. */
				sharedMemoryStage: 'chimera-titans',
				chimeraCalls: decision.chimera
					? decision.chimera.calls : null,
				chimeraTrainCalls: decision.chimera
					? decision.chimera.trainCalls : null,
				reasoning: decision.reasoningStatus || null,
				router: decision.routerStatus || null,
				uncertainty: decision.uncertainty,
			} : null,
			candidates: scored.map(function (x) {
				return { mechanism: x.mechanism, score: x.score,
					baseScore: x.baseScore,
					latentCosine: x.latentCosine,
					citationSupport: x.citationSupport };
			}) };
		try { winner.candidate.result.selection = selection; }
		catch (e) { /* frozen generator result: selection still ran */ }
		try {
			Object.defineProperty(winner.candidate.result,
				'_alternates', { value: scored.slice(1).map(
					function (x) { return x.candidate; }),
					enumerable: false, configurable: true });
		} catch (e) { /* frozen result: no re-selection possible */ }
		return winner.candidate.result;
	};
	/* Exact candidate generators (identity/reason/symbolic/extra/
	 * ML/multi-hop/long-form): one candidate, accepted by the
	 * same executive selection stage after the one Brain.process
	 * decision — not a separate first-hit system. */
	KnowledgeBase.prototype.executiveAccept =
		function (question, mechanism, result, baseScore) {
		var decision = this.brain.process(question, true);
		if (result && typeof result === 'object') {
			if (result.chimera === undefined) {
				try { result.chimera = decision.chimera; } catch (e) {}
			}
			if (result.uncertainty === undefined) {
				try { result.uncertainty = decision.uncertainty; }
				catch (e) {}
			}
		}
		return this.selectCandidates(question, [{
			mechanism: (result && result.mechanism) || mechanism,
			result: result, baseScore: baseScore, sources: [],
		}], decision);
	};
	/** MC solver: parse (A)..(D) choices BEFORE kb-fact/fluency
	 * can preempt with a bare fact. Each choice is scored by
	 * independent paths — corpus bonus, kb-fact exact map,
	 * calculator exact match (stem perceived, choice numerals
	 * compared exactly; a numeric non-match is penalized), and
	 * decision-latent cosine — and the paths vote (a path with
	 * no signal abstains) instead of the old inert top-3 vote. */
	KnowledgeBase.prototype.solveMc = function (question, decisionOpt) {
		var parsed = parseMcQuestion(question);
		if (!parsed) return null;
		var stem = parsed.stem;
		var decision = decisionOpt && decisionOpt.latent
			? decisionOpt : this.brain.process(stem || question, true);
		var self = this;
		var calcEnabled = !this.brain ||
			this.brain.calculatorGroundingEnabled !== false;
		/* Calculator path: the PRIMARY trace only (ledger /
		 * equation / NL / focused expression). Any-trace
		 * matching let intermediate values false-exact-match
		 * distractor choices. */
		var primary = calcEnabled
			? calcPrimaryTrace(stem || question,
				calcPerceive(stem || question)) : null;
		var calcValue = primary &&
			typeof primary.value === 'number' &&
			isFinite(primary.value) ? primary.value : null;
		var negated = /\b(not|never|except|false|incorrect)\b/
			.test(norm(stem));
		/* Extremum stems: the calculator compares choice
		 * values directly when every choice is numeric. */
		var extremum = /\b(largest|greatest|biggest|maximum|highest)\b/
			.test(norm(stem)) ? 'max'
			: /\b(smallest|least|minimum|lowest)\b/
				.test(norm(stem)) ? 'min' : null;
		var fact = null;
		if (global.StanPressAIKB && global.StanPressAIKB.factAnswer) {
			try { fact = global.StanPressAIKB.factAnswer(stem || question); }
			catch (e) { fact = null; }
		}
		var factText = fact == null ? null
			: (typeof fact === 'string' ? fact
				: (fact.text || fact.answer || String(fact)));
		/* Structured-head path: the reason module answers the
		 * stem as its own candidate and its answer is mapped
		 * to a choice — a vote independent of corpus/kb/calc,
		 * instead of preempting the letter format entirely. */
		var reasonText = null;
		if (global.StanPressAIReason &&
				global.StanPressAIReason.answer) {
			try {
				var reasoned = global.StanPressAIReason
					.answer(stem || question, this);
				if (reasoned) {
					reasonText = typeof reasoned === 'string'
						? reasoned : (reasoned.text || null);
				}
			} catch (e) { reasonText = null; }
		}
		var reasonValue = null;
		if (reasonText) {
			var rNums = calcNumeralsIn(
				String(reasonText).replace(/^answer[:\s]*/i, ''));
			if (rNums.length) {
				reasonValue = calcNumeralValue(
					rNums[rNums.length - 1]);
			}
		}
		var choiceValues = parsed.choices.map(function (c) {
			var values = calcEnabled ? calcChoiceValues(c.text) : [];
			/* Percent choices against a percent stem assert
			 * the percentage number (30% == 30 there). */
			if (/%|percent/i.test(stem) && /%\s*$/.test(c.text.trim())) {
				values = values.concat(values.map(function (v) {
					return v * 100;
				}));
			}
			return values;
		});
		var extremumLetter = null;
		if (extremum && choiceValues.every(function (v) {
				return v.length === 1;
			})) {
			var bestIdx = 0;
			choiceValues.forEach(function (v, idx) {
				if (extremum === 'max'
						? v[0] > choiceValues[bestIdx][0]
						: v[0] < choiceValues[bestIdx][0]) {
					bestIdx = idx;
				}
			});
			extremumLetter = parsed.choices[bestIdx].letter;
		}
		/* Evidence gating (see mcQuestionType): corpus/KB views are
		 * weighted/capped by stem shape so they cannot override the
		 * calculator / kb-fact / reason heads or the passage itself.
		 * All-numeric choices: encyclopaedia co-occurrence cannot
		 * decide arithmetic, corpus view off (KeimKern). */
		var gate = mcQuestionType(stem,
			parsed.choices.map(function (c) { return c.text; }));
		var allNumeric = choiceValues.every(function (v, idx) {
			return v.length > 0 &&
				parsed.choices[idx].text.split(/\s+/)
					.filter(Boolean).length <= 3;
		});
		if (allNumeric) gate.corpusWeight = 0;
		gate.corpusFactor = mcCorpusReliabilityFactor(stem,
			parsed.choices.map(function (c) { return c.text; }));
		var choiceLens = parsed.choices.map(function (c) {
			return Math.max(1, c.text.length);
		}).sort(function (a, b) { return a - b; });
		var medianLen = choiceLens[Math.floor(choiceLens.length / 2)] || 1;
		/* Corpus bonuses for all choices in one batch: question
		 * retrieval once (identical values to per-choice mcBonus),
		 * then gated by stem shape; gated-off stems skip retrieval
		 * entirely and the corpus path abstains. */
		var corpusBonuses = gate.corpusWeight > 0
			? self.mcBonuses(stem,
				parsed.choices.map(function (c) { return c.text; }),
				{ corpusOnly: true }).map(function (b) {
					return b * gate.corpusWeight;
				})
			: parsed.choices.map(function () { return 0; });
		var scored = parsed.choices.map(function (c, idx) {
			var numerals = choiceValues[idx];
			var calcExact = calcValue !== null && numerals.some(
				function (n) {
					return calcValuesMatch(calcValue, n);
				});
			if (extremumLetter) {
				calcExact = c.letter === extremumLetter;
			}
			/* Negated stem: matching the computed/fact value
			 * is evidence AGAINST the choice. */
			var calcBonus = calcExact ? (negated ? -10 : 10)
				: ((calcValue !== null || extremumLetter) &&
					numerals.length ? (negated ? 0 : -2) : 0);
			var kbMatch = factText !== null &&
				(choiceMatchesFact(c.text, factText) ||
					numerals.some(function (n) {
						var fv = calcNumeralValue(factText);
						return fv !== null && calcValuesMatch(fv, n);
					}));
			/* kb-table view: tanh-capped by stem type (raw sum ran
			 * to ~+10 and could outvote every structured head);
			 * pure label sets get no kb-table vote either. */
			var kbTableBonus = global.StanPressAIKB && !gate.labelSet
				? mcKbContribution(gate.type,
					global.StanPressAIKB.kbBonus(stem, c.text),
					global.StanPressAIKB.commonsenseBonus(stem, c.text),
					negated)
				: 0;
			var prior = mcChoicePrior(gate.type, stem, c.text, medianLen,
				parsed.choices.some(function (o, oi) {
					return oi < idx &&
						norm(o.text) === norm(c.text);
				})) * (gate.labelSet ? 0 : 1); /* no label head here: priors must not pick the label */
			var reasonMatch = !!reasonText &&
				((reasonValue !== null && numerals.some(
					function (n) {
						return calcValuesMatch(reasonValue, n);
					})) || choiceMatchesFact(c.text,
					String(reasonText)
						.replace(/^answer[:\s]*/i, '')));
			return { letter: c.letter, text: c.text,
				corpusBonus: corpusBonuses[idx],
				calcBonus: calcBonus, calcExact: calcExact && !negated,
				kbFactBonus: kbMatch ? (negated ? -6 : 6) : 0,
				kbFactMatch: kbMatch && !negated,
				kbTableBonus: kbTableBonus, prior: prior,
				reasonBonus: reasonMatch ? (negated ? -4 : 4) : 0,
				reasonMatch: reasonMatch && !negated,
				latentCosine: decision.latent
					? cosine(decision.latent,
						bundle((stem ? stem + ' ' : '') + c.text)) : 0,
				votes: 0, bonus: 0 };
		});
		var paths = {
			corpus: pathVoteLetter(scored, 'corpusBonus', 1e-9),
			kb: pathVoteLetter(scored, 'kbFactBonus', 0),
			kbTable: pathVoteLetter(scored, 'kbTableBonus', 1e-9),
			calc: pathVoteLetter(scored, 'calcBonus', 0),
			reason: pathVoteLetter(scored, 'reasonBonus', 0),
			/* Latent is the weakest path: it votes only on a
			 * clear margin, never on tie noise. */
			latent: pathVoteLetter(scored, 'latentCosine', 0.08),
		};
		var ballots = [paths.corpus, paths.kb, paths.kbTable,
			paths.calc, paths.reason, paths.latent].filter(Boolean);
		/* Margin-relative KB cap (KeimKern kb_shrink): when the
		 * non-KB evidence already separates the choices decisively,
		 * shrink the kb-table view so it can only break near-ties,
		 * never overturn a clear calculator/fact/reason/passage
		 * read. */
		var baseScores = scored.map(function (c) {
			return c.corpusBonus + c.calcBonus + c.kbFactBonus +
				c.reasonBonus + c.prior;
		}).sort(function (a, b) { return b - a; });
		var baseMargin = baseScores[0] -
			(baseScores.length > 1 ? baseScores[1] : 0);
		var kbShrink = baseMargin > 2
			? Math.max(0.45, Math.sqrt(2 / baseMargin)) : 1;
		scored.forEach(function (c) {
			c.votes = ballots.filter(function (l) {
				return l === c.letter;
			}).length;
			c.bonus = c.corpusBonus + c.calcBonus + c.kbFactBonus +
				kbShrink * c.kbTableBonus + c.reasonBonus + c.prior +
				0.10 * c.votes;
		});
		scored.sort(function (a, b) { return b.bonus - a.bonus; });
		var margin = scored[0].bonus - (scored[1] ? scored[1].bonus : 0);
		var vote = voteAnswers('multiple-choice', ballots.map(
			function (l) { return 'Answer: ' + l; }));
		var confidence = Math.min(0.97, Math.max(0.42,
			0.42 + 0.10 * Math.min(margin, 3) +
			(vote.strictMajority && vote.answer === scored[0].letter
				? 0.12 : 0)));
		if (scored[0].calcExact) confidence = 0.97;
		else if (scored[0].kbFactMatch) {
			confidence = Math.max(confidence, 0.92);
		}
		var hits = this.search(stem + ' ' + scored[0].text, 2)
			.filter(function (h) {
				return h.chunk.source !== 'identity' &&
					h.chunk.source !== 'system';
			});
		var result = {
			answered: true, mechanism: 'mc-corpus-bonus',
			text: 'Answer: (' + scored[0].letter + ') ' + scored[0].text,
			citations: hits.map(function (h) {
				return { url: h.chunk.url, title: h.chunk.title, source: h.chunk.source };
			}),
			confidence: confidence,
			questionType: gate.type, corpusWeight: gate.corpusWeight,
			kbShrink: kbShrink,
			scores: scored, vote: vote, paths: paths,
			primaryTrace: primary,
			uncertainty: decision.uncertainty,
			chimera: decision.chimera, grounding: decision.grounding,
			groundingStatus: decision.groundingStatus,
		};
		/* Citation sources for the seam, non-enumerable so they
		 * never leak into proof traces / UI payloads. */
		Object.defineProperty(result, '_sources', {
			value: hits.map(function (h, i) {
				return { id: (h.chunk.url || 'chunk') + '#' + i,
					text: h.chunk.title + '. ' + h.chunk.text };
			}), enumerable: false });
		return result;
	};
	/* Extractive candidate (best sentence per top chunk) as a
	 * seam candidate; null when below the evidence threshold.
	 * Confidence is finalized by seamAnswer once the single
	 * Brain.process decision for the seam exists. */
	KnowledgeBase.prototype.extractiveCandidate =
		function (question, options) {
		options = options || {};
		/* SOUL/PERSONALITY identity chunks are persona material,
		 * not evidence for arbitrary questions: they used to win
		 * extractive selection for unrelated math questions (a
		 * PERSONALITY.md line as the answer), and identity
		 * questions are handled by identityAnswer upstream.
		 * MEMORY.md chunks stay retrievable evidence: remembered
		 * facts must answer ordinary questions about them. */
		var hits = this.search(question, (options.limit || 4) * 2)
			.filter(function (h) {
				return h.chunk.source !== 'system' &&
					(h.chunk.source !== 'identity' ||
						h.chunk.identityFile === 'memory');
			}).slice(0, options.limit || 4);
		var qWords = contentWords(question);
		var hasEvidence = hits.some(function (hit) {
			var text = (hit.chunk.title + ' ' + hit.chunk.text).toLowerCase();
			return qWords.some(function (w) { return text.indexOf(w) !== -1; });
		});
		if (!hits.length || hits[0].bm25 <= 0 || !hasEvidence) return null;
		var picked = [];
		var citations = [];
		var seenUrl = {};
		hits.forEach(function (hit) {
			var sentences = splitSentences(hit.chunk.text);
			var ranked = sentences.map(function (sentence) {
				var sWords = contentWords(sentence);
				var overlap = qWords.filter(function (w) {
					return sWords.indexOf(w) !== -1;
				}).length;
				return { sentence: sentence, overlap: overlap };
			}).sort(function (a, b) { return b.overlap - a.overlap; });
			var best = ranked[0];
			if (best && (best.overlap > 0 || picked.length === 0) &&
					!picked.some(function (x) {
						return x.text === best.sentence;
					})) {
				picked.push({ text: best.sentence, url: hit.chunk.url,
					title: hit.chunk.title, source: hit.chunk.source });
			}
			if (!seenUrl[hit.chunk.url]) {
				seenUrl[hit.chunk.url] = true;
				citations.push({ url: hit.chunk.url,
					title: hit.chunk.title, source: hit.chunk.source });
			}
		});
		picked = picked.slice(0, 3);
		if (!picked.length) return null;
		/* Evidence bar: at least one picked sentence must
		 * share two content words with the question (or the
		 * question is a short keyword lookup sharing one).
		 * A single incidental word is not grounding. Light
		 * suffix stemming so prefer/prefers, widget/widgets
		 * count as the same word. */
		var stemLite = function (w) {
			return w.replace(/(ing|ed|es|s)$/, '');
		};
		var qStems = qWords.map(stemLite);
		var bestOverlap = Math.max.apply(null, picked.map(
			function (x) {
				var sStems = contentWords(x.text).map(stemLite);
				return qStems.filter(function (w) {
					return sStems.indexOf(w) !== -1;
				}).length;
			}));
		if (bestOverlap < 2 && qWords.length > 2) return null;
		var coverage = qWords.length
			? qWords.filter(function (w) {
				return picked.map(function (x) { return x.text; })
					.join(' ').toLowerCase().indexOf(w) !== -1;
			}).length / qWords.length
			: 0;
		var identity = options.identity || this.identity;
		return { mechanism: 'extractive', baseScore: 0,
			coverage: coverage, identity: identity,
			sentences: picked,
			sources: hits.map(function (hit, i) {
				return { id: (hit.chunk.url || 'chunk') + '#' + i,
					text: hit.chunk.title + '. ' + hit.chunk.text };
			}),
			result: { answered: true,
				text: applyPersonality(picked.map(function (x) {
					return x.text;
				}).join(' '), identity),
				citations: citations.slice(0, 4), confidence: 0 } };
	};
	/* Competitive candidate generation for the executive:
	 * build MC/kb-fact/calculator/extractive/conversational
	 * candidates, run Brain.process ONCE (perception/calculator
	 * + Chimera/reasoning latent), score with that decision
	 * (+ citation support), return the winner — or the honest
	 * decline when no candidate clears its evidence bar. */
	KnowledgeBase.prototype.seamAnswer =
		function (question, options, mcParsed) {
		options = options || {};
		var candidates = [];
		var decision = null;
		var extractive = null;
		if (mcParsed) {
			decision = this.brain.process(question, true);
			var mc = this.solveMc(question, decision);
			if (mc) {
				candidates.push({ mechanism: 'mc', result: mc,
					baseScore: 0.62 + 0.33 * mc.confidence,
					claimText: (mcParsed.stem || '') + ' ' +
						mc.text.replace(/^Answer:\s*\([A-F]\)\s*/, ''),
					sources: mc._sources || [] });
			}
			extractive = this.extractiveCandidate(
				mcParsed.stem || question, options);
			if (extractive) {
				/* Format mismatch: a prose sentence does not
				 * answer a letter-choice question. */
				extractive.formatPenalty = 0.55;
				candidates.push(extractive);
			}
		} else {
			if (global.StanPressAIKB &&
					global.StanPressAIKB.factAnswer) {
				var fact = null;
				try { fact = global.StanPressAIKB.factAnswer(question); }
				catch (e) { fact = null; }
				if (fact) {
					candidates.push({ mechanism: 'kb-fact',
						baseScore: 0.80, sources: [],
						result: { answered: true, mechanism: 'kb-fact',
							text: typeof fact === 'string' ? fact
								: (fact.text || fact.answer || String(fact)),
							citations: [], confidence: 0.92 } });
				}
			}
			var calcEnabled = !this.brain ||
				this.brain.calculatorGroundingEnabled !== false;
			if (calcEnabled && calcLooksLikeMath(question)) {
				var primary = calcPrimaryTrace(question,
					calcPerceive(question));
				if (primary && typeof primary.value === 'number' &&
						isFinite(primary.value)) {
					candidates.push({ mechanism: 'calculator',
						baseScore: 0.90, sources: [], support: 1,
						result: { answered: true,
							mechanism: 'calculator-grounding',
							text: primary.answerText ||
								primary.resultText,
							citations: [], confidence: 0.99 } });
				}
			}
			extractive = this.extractiveCandidate(question, options);
			if (extractive) candidates.push(extractive);
			if (global.StanPressAIFluency &&
					global.StanPressAIFluency.answerConversational) {
				try {
					var conv = global.StanPressAIFluency
						.answerConversational(question, [], this.persona);
					if (conv && conv.text && conv.confidence >= 0.6) {
						candidates.push({ mechanism: 'conversational',
							baseScore: 0.55 * conv.confidence,
							sources: [],
							result: { answered: true,
								mechanism: 'conversational',
								text: conv.text, citations: [],
								confidence: conv.confidence } });
					}
				} catch (e) { /* fluency is additive */ }
			}
			decision = this.brain.process(question,
				candidates.length > 0);
		}
		if (extractive) {
			extractive.result.confidence = Math.min(1, Math.max(0,
				(0.35 + extractive.coverage * 0.65) *
				(1 - 0.1 * decision.uncertainty)));
			extractive.baseScore = 0.72 *
				extractive.result.confidence *
				(extractive.formatPenalty || 1);
			extractive.result.chimera = decision.chimera;
			extractive.result.uncertainty = decision.uncertainty;
		}
		candidates.forEach(function (candidate) {
			if (candidate.result.chimera === undefined) {
				candidate.result.chimera = decision.chimera;
			}
			if (candidate.result.uncertainty === undefined) {
				candidate.result.uncertainty = decision.uncertainty;
			}
		});
		if (!candidates.length) {
			return { answered: false, chimera: decision.chimera,
				text: 'I could not find that in this website\'s knowledge pack. ' +
					'Try rephrasing, or browse the site pages linked below.',
				citations: [], confidence: 0,
				selection: { winner: null, latentUsed: true,
					citationVerifierUsed: false, candidates: [] } };
		}
		return this.selectCandidates(question, candidates, decision);
	};

	KnowledgeBase.prototype.ensureSkills = function () {
		this.brain.ensure();
		if (!this.skills && global.StanPressAISkills) {
			this.skills = global.StanPressAISkills.createSkills(this);
			/* Share the Brain's library so learned skills persist
			 * across KB instances in the session. */
			if (this.brain.skills && this.brain.skills.library) {
				this.skills.library = this.brain.skills.library;
			}
		}
		return this.skills || null;
	};
	/* Code execution verification loop (architecture addition):
	 * candidate code + tests run in the skills sandbox (Worker-
	 * isolated in browsers, bounded repair iterations, no
	 * network). Only verified code is labelled verified; verified
	 * traces train Titans/Chimera/reasoning and enter the skill
	 * library. Async because Worker execution is async. */
	KnowledgeBase.prototype.verifyCode = function (code, tests, problem) {
		var skills = this.ensureSkills();
		if (!skills || !this.brain.architecture.codeVerificationEnabled) {
			return Promise.resolve({ verified: false, label: 'unverified',
				code: String(code || ''), repairs: [], attempts: 0,
				error: 'code verification module not loaded or disabled' });
		}
		var self = this;
		return global.StanPressAISkills.verifyCode({
			code: code, tests: tests, brain: this.brain,
			problem: problem || '',
		}).then(function (out) {
			if (out.verified &&
				self.brain.architecture.skillLibraryEnabled) {
				var skill = skills.library.learnFromTrace({
					problem: problem || 'verified code',
					solution: out.code, kind: 'code',
				});
				skills.library.record(skill.id, true);
				out.skillId = skill.id;
			}
			return out;
		});
	};

	/* Generator-vs-calculator competition, shared by exact
	 * generators and multi-hop retrieval: when perception has
	 * a primary trace (or the candidate carries code, which
	 * needs a runner-up for re-selection), the candidate does
	 * not first-hit return — it competes in executive
	 * selection. Agreement keeps the richer candidate text;
	 * disagreement lets the exact trace win. Returns null
	 * when no competition applies. */
	KnowledgeBase.prototype.competeWithCalculator =
		function (question, generator, options) {
		options = options || {};
		fenceUnfencedCode(question, generator.result);
		var calcEnabled = !this.brain ||
			this.brain.calculatorGroundingEnabled !== false;
		var primary = calcEnabled && calcLooksLikeMath(question)
			? calcPrimaryTrace(question, calcPerceive(question))
			: null;
		var hasPrimary = primary &&
			typeof primary.value === 'number' &&
			isFinite(primary.value);
		var hasCode = extractCodeBlocks(
			generator.result.text || '').length > 0;
		if (!hasPrimary && !hasCode) return null;
		var agrees = hasPrimary && calcNumeralsIn(
			generator.result.text || '')
			.map(calcNumeralValue)
			.some(function (v) {
				return v !== null &&
					calcValuesMatch(v, primary.value);
			});
		var candidates = [{
			mechanism: generator.result.mechanism ||
				generator.mechanism,
			result: generator.result,
			baseScore: hasPrimary && !agrees
				? Math.min(generator.baseScore, 0.78)
				: hasPrimary && agrees
					? Math.max(generator.baseScore, 1.0)
					: generator.baseScore,
			sources: generator.sources || [],
			claimText: generator.claimText,
		}];
		if (hasPrimary) {
			candidates.push({ mechanism: 'calculator',
				baseScore: 0.92, sources: [], support: 1,
				result: { answered: true,
					mechanism: 'calculator-grounding',
					text: primary.answerText ||
						primary.resultText,
					citations: [], confidence: 0.99 } });
		}
		if (hasCode) {
			var alt = this.extractiveCandidate(question, options);
			if (alt) {
				alt.baseScore = 0.45;
				candidates.push(alt);
			}
		}
		if (candidates.length < 2) return null;
		var decision = this.brain.process(question, true);
		candidates.forEach(function (candidate) {
			if (candidate.result.chimera === undefined) {
				candidate.result.chimera = decision.chimera;
			}
			if (candidate.result.uncertainty === undefined) {
				candidate.result.uncertainty = decision.uncertainty;
			}
		});
		return this.selectCandidates(question, candidates, decision);
	};

	KnowledgeBase.prototype.answerUngrounded = function (question, options) {
		options = options || {};
		/* Stage order (interconnection audit): perception and
		 * format parsing come before generation. An MC
		 * question is parsed FIRST so no generator can preempt
		 * it with a bare value/fact and lose the letter; the
		 * generators then vote inside solveMc. Identity is
		 * exact and non-MC by construction. */
		var mcParsed = parseMcQuestion(question);
		if (mcParsed) return this.seamAnswer(question, options, mcParsed);
		var idAns = identityAnswer(question, this.persona,
			options.identity || this.identity);
		if (idAns) return this.executiveAccept(question, 'identity', idAns, 0.95);
		/* Exact generators submit a candidate; they no longer
		 * first-hit return. When calculator perception has a
		 * primary trace, generator and calculator compete in
		 * executive selection: agreement keeps the richer
		 * generator text, disagreement (a partial first-step
		 * word-problem answer) lets the exact trace win. */
		var generator = null;
		if (global.StanPressAIReason && global.StanPressAIReason.answer) {
			var reasoned = global.StanPressAIReason.answer(question, this);
			if (reasoned) {
				generator = { mechanism: 'reason',
					result: typeof reasoned === 'string'
						? { answered: true, mechanism: 'reason', text: reasoned, citations: [], confidence: 0.9 }
						: reasoned, baseScore: 0.95 };
			}
		}
		if (!generator && global.StanPressAISymbolic && global.StanPressAISymbolic.answer) {
			var sym = global.StanPressAISymbolic.answer(question);
			if (sym) {
				generator = { mechanism: 'symbolic',
					result: typeof sym === 'string' ? { answered: true, mechanism: 'symbolic', text: sym, citations: [], confidence: 0.9 } : sym,
					baseScore: 0.90 };
			}
		}
		if (!generator && global.StanPressAIExtra && global.StanPressAIExtra.answer) {
			try {
				var extra = global.StanPressAIExtra.answer(question, options.extra || {});
				if (extra && extra.answered) {
					generator = { mechanism: 'extra', result: extra,
						baseScore: extra.confidence || 0.85 };
				}
			} catch (e) { /* extra module is additive; fall through */ }
		}
		if (!generator && global.StanPressAIML) {
			var mlAns = null;
			['moreMlAnswer','nlpAnswer','sweepMlAnswer','multimodalAnswer'].forEach(function (fn) {
				if (!mlAns && global.StanPressAIML[fn]) { try { mlAns = global.StanPressAIML[fn](question); } catch (e) { mlAns = null; } }
			});
			if (mlAns) {
				generator = { mechanism: 'ml',
					result: typeof mlAns === 'string' ? { answered: true, mechanism: 'ml', text: mlAns, citations: [], confidence: 0.85 } : mlAns,
					baseScore: 0.85 };
			}
		}
		if (generator) {
			var competed = this.competeWithCalculator(
				question, generator, options);
			if (competed) return competed;
			return this.executiveAccept(question,
				generator.mechanism, generator.result,
				generator.baseScore);
		}
		/* kb-fact, calculator, extractive and conversational
		 * compete as scored candidates in executive selection.
		 * Multi-hop and long-form are cue-gated generators,
		 * then fall into the same selection stage when they
		 * decline. A code request is not a long-form request:
		 * "write a function" used to compose an essay scaffold
		 * and bypass code generation + verification entirely. */
		var longformCue = /\b(write|compose|essay|article|explain in detail|long[- ]form|opinion)\b/i
				.test(question) && !codeRequestCue(question);
		var multihopPossible = !!(this.brain.architecture.multihopEnabled &&
			global.StanPressAISkills);
		if (!longformCue && !multihopPossible) {
			return this.seamAnswer(question, options, null);
		}
		/* Multi-hop retrieval upgrade: only when the question
		 * carries a multi-hop cue and the chained evidence has
		 * >=2 hops; single-hop questions keep the seam path. */
		if (multihopPossible) {
			var skills = this.ensureSkills();
			if (skills && skills.retriever &&
				global.StanPressAISkills.decomposeQuery(question)
					.multiHopCue) {
				var mh = skills.retriever.answer(question);
				if (mh.answered && mh.chain && mh.chain.length >= 2) {
					mh.multihop = {
						hops: mh.chain.length,
						chain: mh.chain.map(function (l) {
							return { hop: l.hop, via: l.via,
								title: l.chunk.title, url: l.chunk.url,
								score: l.score, trust: l.trust };
						}),
						decomposition: mh.decomposition,
					};
					/* Multi-hop retrieval is a candidate, not a
					 * preemption: a word problem whose chained
					 * evidence is unrelated prose must lose to
					 * the exact calculator ledger. */
					var mhGenerator = { mechanism: 'multi-hop',
						result: mh,
						baseScore: mh.confidence || 0.8 };
					var mhCompeted = this.competeWithCalculator(
						question, mhGenerator, options);
					if (mhCompeted) return mhCompeted;
					return this.executiveAccept(question, 'multi-hop', mh, mh.confidence || 0.8);
				}
			}
		}
		if (longformCue && global.StanPressAIFluency &&
				global.StanPressAIFluency.composeLongForm) {
			var lf = global.StanPressAIFluency.composeLongForm(
				question, this.chunks || []);
			if (lf) {
				return this.executiveAccept(question, 'longform',
					{ answered: true, mechanism: 'longform',
						text: typeof lf === 'string' ? lf : lf.text, citations: (lf && lf.citations) || [], confidence: 0.7 }, 0.7);
			}
		}
		return this.seamAnswer(question, options, null);
	};

	/** Every answer passes the calculator verification gate:
	 * step claims corrected, bare wrong numerals replaced,
	 * uncomputable expressions fail closed, and a math question
	 * the tiers declined is answered from the exact trace. */
	KnowledgeBase.prototype.answer = function (question, options) {
		var result = this.answerUngrounded(question, options);
		if (!result || typeof result.text !== 'string') return result;
		var enabled = !this.brain ||
			this.brain.calculatorGroundingEnabled !== false;
		var grounded = calcGroundAnswer(question, result.text, enabled);
		result.text = grounded.text;
		result.grounding = grounded.report;
		result.groundingStatus = calcGroundingStatus(grounded.report);
		if (enabled && !result.answered && calcLooksLikeMath(question) &&
			!grounded.report.calculations.length &&
			calcHasUncomputable(question)) {
			result.answered = true;
			result.mechanism = 'calculator-grounding';
			result.text = "I can't compute that exactly — the expression is " +
				'undefined or outside exact calculation (for example, ' +
				'division by zero or a domain error).';
			result.confidence = 0.99;
			grounded.report.hedged.push(question);
			result.groundingStatus = calcGroundingStatus(grounded.report);
		} else if (enabled && !result.answered &&
			grounded.report.calculations.length &&
			calcLooksLikeMath(question)) {
			var trace = calcPrimaryTrace(question,
				grounded.report.calculations);
			result.answered = true;
			result.mechanism = 'calculator-grounding';
			result.text = trace.answerText || trace.resultText;
			result.confidence = 0.99;
			result.citations = result.citations || [];
			grounded.report.verifiedNumerals =
				calcNumeralsIn(result.text).length;
			result.groundingStatus = calcGroundingStatus(grounded.report);
		}
		/* Skill library: verified calculator traces become
		 * reusable macros; a declined question first tries a
		 * pattern-matched skill before giving up. */
		if (global.StanPressAISkills &&
			this.brain.architecture.skillLibraryEnabled) {
			var kbSkills = this.ensureSkills();
			if (kbSkills && kbSkills.library) {
				if (result.answered && grounded.report.calculations.length) {
					var learned = kbSkills.library.learnFromTrace({
						problem: question, solution: result.text,
						kind: 'calc',
					});
					kbSkills.library.record(learned.id, true);
					result.skillLearned = learned.id;
				} else if (!result.answered) {
					var found = kbSkills.library.retrieve(question, 3)
						.filter(function (r) {
							return r.patternMatch && r.score >= 0.8;
						})[0];
					if (found) {
						var applied = kbSkills.library.apply(
							found, question);
						if (applied.ok && applied.text) {
							/* Skill text replaces the answer only
							 * after passing the same calculator
							 * gate as every other answer path:
							 * wrong step claims are corrected and
							 * uncomputable numerals fail closed. */
							var regrounded = calcGroundAnswer(
								question, applied.text, enabled);
							kbSkills.library.record(found.skill.id, true);
							result.answered = true;
							result.mechanism = 'skill-library';
							result.text = regrounded.text;
							result.grounding = regrounded.report;
							result.groundingStatus =
								calcGroundingStatus(regrounded.report);
							result.confidence = 0.9;
							result.skillUsed = found.skill.id;
						}
					}
				}
			}
		}
		/* Architecture additions on the final answer: proof-
		 * carrying trace (inspectable, replayable), router
		 * abstention/escalation surfacing. The calculator gate
		 * above remains the final authority on numerals. */
		var decision = this.brain ? this.brain.lastDecision : null;
		if (decision) {
			result.router = decision.router || null;
			result.routerStatus = decision.routerStatus;
			result.abstain = !!decision.abstain;
			result.escalate = !!decision.escalate;
			if (result.abstain && !result.answered) {
				result.text = 'I am abstaining on this one: calibrated ' +
					'uncertainty is too high for a reliable local ' +
					'answer, and no escalation endpoint is configured.';
			}
		}
		if (global.StanPressAIPlus && this.brain &&
			this.brain.architecture.proofTraceEnabled) {
			this.brain.ensure();
			result.proofTrace = global.StanPressAIPlus.buildProofTrace({
				question: question, result: result,
				decision: decision || {}, brain: this.brain,
			});
			result.proofStatus = 'proof trace=' +
				result.proofTrace.traceHash +
				' verified-spans=' + result.proofTrace.verifiedSpans +
				' generated-spans=' + result.proofTrace.generatedSpans +
				' citations=' + result.proofTrace.citations.length +
				' calculator-checks=' +
				result.proofTrace.calculatorChecks.length;
		}
		return result;
	};

	/* Async answer path: sync answer() first (calculator gate +
	 * proof trace), then phase-2 code verification on any fenced
	 * code block, attached to attribution/proof trace with its
	 * fail-closed label. No code block = sync result unchanged. */
	KnowledgeBase.prototype.answerAsync = function (question, options) {
		options = options || {};
		var result = this.answer(question, options);
		if (!result || typeof result.text !== 'string' ||
				!extractCodeBlocks(result.text).length ||
				!this.brain || !this.brain.verifyCodeAnswer) {
			return Promise.resolve(result);
		}
		var self = this;
		/* Oracle: caller options first, else examples stated
		 * in the question — the same oracle feeds the initial
		 * verification and the repair loop. */
		var codeVerifyOpts = Object.assign({},
			options.codeVerify || {});
		if (!codeVerifyOpts.examples && !codeVerifyOpts.tests &&
				!codeVerifyOpts.spec) {
			var promptExamples = derivePromptCodeExamples(question);
			if (promptExamples.length) {
				codeVerifyOpts.examples = promptExamples;
			}
		}
		return this.brain.verifyCodeAnswer(result.text,
			codeVerifyOpts).then(function (verification) {
			attachCodeVerification(result, verification,
				{ flagFailure: false });
			if (verification.label !== 'failed' &&
					verification.label !== 'unverified') {
				return result;
			}
			/* Failure: attempt the existing bounded repair
			 * (KnowledgeBase.verifyCode over the skills
			 * sandbox) when an oracle is available; only a
			 * verified repair replaces the code block.
			 * Otherwise the failure is flagged in the text. */
			var blocks = extractCodeBlocks(result.text);
			var tests = blocks.length === 1
				? deriveCodeRepairTests(codeVerifyOpts,
					blocks[0].code) : [];
			var lang = blocks.length ? blocks[0].language : '';
			var repairable = tests.length && global.StanPressAISkills &&
				self.brain.architecture.codeVerificationEnabled &&
				(!lang || /^(js|javascript|ts|typescript|mjs|cjs)$/
					.test(lang));
			if (!repairable) {
				return reselectAfterCodeFailure(self, question, result,
					verification, tests.length
						? 'repair unavailable'
						: 'no test oracle supplied');
			}
			/* Verifier findings feed the repair loop as the
			 * problem statement, instead of repair searching
			 * blind from the original question alone. */
			var findings = (verification.blocks || []).map(
				function (b) {
					var msgs = ((b.staticCheck &&
						b.staticCheck.findings) || [])
						.map(function (f) {
							return f.message || f.code || '';
						}).filter(Boolean);
					return b.language + ':' + b.label +
						(msgs.length
							? ' (' + msgs.slice(0, 3).join('; ') + ')'
							: '');
				}).join(', ');
			return self.verifyCode(blocks[0].code, tests,
				question + '\nCode verification failed: ' +
				verification.label +
				(findings ? ' [' + findings + ']' : ''))
				.then(function (repair) {
					result.codeRepair = { attempted: true,
						verified: !!repair.verified,
						repairs: repair.repairs || [],
						attempts: repair.attempts || 0,
						error: repair.error || null };
					if (repair.verified && repair.code &&
							repair.code !== blocks[0].code) {
						var repairedText = result.text.replace(
							/```([A-Za-z0-9_+#.-]*)[^\S\n]*\n[\s\S]*?```/,
							function () {
								return '```' + lang + '\n' +
									repair.code.replace(/\n?$/, '\n') +
									'```';
							});
						/* The repaired answer re-enters the same
						 * verification + calculator gates; only
						 * a repair that passes both is claimed
						 * repaired-verified. */
						return self.brain.verifyCodeAnswer(
							repairedText, codeVerifyOpts)
							.then(function (recheck) {
							if (recheck.label !== 'verified' &&
									recheck.label !==
										'static-verified') {
								result.codeRepair.verified = false;
								return reselectAfterCodeFailure(
									self, question, result,
									verification,
									'repair failed re-verification');
							}
							var enabled = !self.brain ||
								self.brain
									.calculatorGroundingEnabled !== false;
							var regrounded = calcGroundAnswer(
								question, repairedText, enabled);
							result.text = regrounded.text +
								'\n\nCode verification: the ' +
								'original code failed verification; the ' +
								'repaired version above passed ' +
								tests.length + ' test(s)' +
								(repair.repairs && repair.repairs.length
									? ' after repair: ' +
										repair.repairs.join('; ') : '') + '.';
							result.grounding = regrounded.report;
							result.groundingStatus =
								calcGroundingStatus(regrounded.report);
							result.codeVerification = recheck;
							result.codeVerifyLabel =
								'repaired-verified';
							return result;
						});
					}
					return reselectAfterCodeFailure(self, question,
						result, verification,
						'bounded repair attempted, ' +
							'no verified repair found');
				}).catch(function () {
					result.codeRepair = { attempted: true,
						verified: false, repairs: [], attempts: 0,
						error: 'repair failed to run' };
					return reselectAfterCodeFailure(self, question,
						result, verification,
						'bounded repair attempted, ' +
							'no verified repair found');
				});
		});
	};

	/* --------------------------------------------------- summarize */

	/* Sync summary. When fluency is loaded this is its exact
	 * extractiveSummary (conversational mean-TF). The TF+HDC+CfC
	 * variant below remains only for synchronous callers before the
	 * lazy module arrives; async/UI paths use summarizeAsync, which
	 * force-loads fluency and rejects rather than approximating. */
	function summarize(text, maxSentences) {
		maxSentences = maxSentences || 3;
		var fluency = global.StanPressAIFluency;
		if (fluency && fluency.extractiveSummary) {
			var exact = fluency.extractiveSummary(htmlToText(text), maxSentences);
			if (exact) return exact;
			return htmlToText(text).replace(/\s+/g, ' ').trim();
		}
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

	/* ------------------------------------------- browser seams (full-scale)
	 * Host/browser adapters for the seams the pure-JS modules decline:
	 * PNG/JPEG/etc. image decode (createImageBitmap + canvas), compressed
	 * audio decode (WebAudio decodeAudioData), video frame extraction
	 * (<video> + canvas), fetch_and_summarize (fetch), and MCP/api
	 * execution transport (fetch JSON-RPC). Static-hosting honest: no
	 * default server or endpoint anywhere below — every URL/endpoint is
	 * supplied by the caller/user, fetch is CORS-bound, and failures are
	 * plain errors (never a silent approximation). Decoded shapes are
	 * exactly what stanpress-ai-ml.js already consumes: images
	 * {width,height,data:RGBA} for imageStats/ocrLite/analyzeFrames,
	 * audio {samples:[...],sampleRate} for analyzeAudio.
	 * Caps mirror pseudo_multimodal.rs: MAX_PAYLOAD_BYTES 8 MiB,
	 * MAX_IMAGE_PIXELS 4,000,000, MAX_IMAGE_SIDE 4096,
	 * MAX_AUDIO_SAMPLES 48,000*120, MAX_FRAMES 64,
	 * MAX_VIDEO_PAYLOAD_BYTES 16 MiB, MAX_VIDEO_TOTAL_PIXELS 8,000,000.
	 * Callers may raise byte caps explicitly via opts.maxBytes; decoded
	 * pixel/sample/frame caps stay (oversize images/frames are
	 * downscaled to fit, audio is truncated with truncated:true). */
	var SEAM_LIMITS = {
		maxPayloadBytes: 8 * 1024 * 1024,
		maxVideoPayloadBytes: 16 * 1024 * 1024,
		maxImagePixels: 4000000,
		maxImageSide: 4096,
		maxAudioSamples: 48000 * 120,
		maxFrames: 64,
		maxVideoTotalPixels: 8000000,
	};
	function seamError(code, message) {
		var err = new Error(message);
		err.code = code;
		return err;
	}
	function isBlobLike(value) {
		return !!value && typeof value === 'object' &&
			typeof value.arrayBuffer === 'function' &&
			typeof value.size === 'number';
	}
	/** Blob/File | ArrayBuffer/view | data: URL -> Blob. A file: URL is
	 * refused exactly as in Rust decode_payload (prompt text must never
	 * become a local-file read); use attachFileInput/<input type=file>
	 * so the user picks the file themselves. */
	function inputToBlob(input, opts) {
		opts = opts || {};
		var maxBytes = opts.maxBytes == null
			? SEAM_LIMITS.maxPayloadBytes : opts.maxBytes;
		var blob = null;
		if (isBlobLike(input)) {
			blob = input;
		} else if (input instanceof ArrayBuffer || ArrayBuffer.isView(input)) {
			blob = new Blob([input], { type: opts.type || '' });
		} else if (typeof input === 'string' && /^data:/i.test(input.trim())) {
			var text = input.trim();
			var comma = text.indexOf(',');
			if (comma < 0) throw seamError('bad-data-url', 'Malformed data: URL.');
			var meta = text.slice(5, comma);
			var mime = meta.split(';')[0] || opts.type || '';
			var payload = text.slice(comma + 1);
			if (/;base64$/i.test(meta) || /;base64;/i.test(meta)) {
				var binary;
				try { binary = atob(payload.replace(/\s+/g, '')); }
				catch (e) { throw seamError('bad-data-url', 'data: URL is not valid base64.'); }
				var bytes = new Uint8Array(binary.length);
				for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
				blob = new Blob([bytes], { type: mime });
			} else {
				blob = new Blob([decodeURIComponent(payload)], { type: mime });
			}
		} else if (typeof input === 'string' && /^file:/i.test(input.trim())) {
			throw seamError('file-input-required',
				'file: paths are not read from text (same refusal as Rust ' +
				'decode_payload). Pick the file with a file input instead ' +
				'(StanPressAI.attachFileInput) so the browser hands it over.');
		} else {
			throw seamError('bad-input',
				'Expected a File/Blob, ArrayBuffer/typed array, or data: URL.');
		}
		if (isFinite(maxBytes) && blob.size > maxBytes) {
			throw seamError('payload-too-large',
				'Payload is ' + blob.size + ' bytes, over the ' + maxBytes +
				'-byte cap (pseudo_multimodal MAX_PAYLOAD_BYTES; raise ' +
				'opts.maxBytes explicitly to accept more).');
		}
		return blob;
	}
	function canvas2d(width, height) {
		var canvas = null;
		if (typeof OffscreenCanvas !== 'undefined') {
			canvas = new OffscreenCanvas(width, height);
		} else if (typeof document !== 'undefined' && document.createElement) {
			canvas = document.createElement('canvas');
			canvas.width = width;
			canvas.height = height;
		} else {
			throw seamError('canvas-unavailable',
				'No OffscreenCanvas or document canvas in this browser/context.');
		}
		var ctx = canvas.getContext && canvas.getContext('2d');
		if (!ctx) throw seamError('canvas-unavailable', '2d canvas context unavailable.');
		return { canvas: canvas, ctx: ctx };
	}
	/** Fit (w,h) inside the Rust image caps, preserving aspect. */
	function fitImageDims(width, height, maxPixels, maxSide) {
		var scale = Math.min(1, maxSide / width, maxSide / height,
			Math.sqrt(maxPixels / (width * height)));
		if (scale >= 1) return { width: width, height: height, downscaled: false };
		return {
			width: Math.max(1, Math.floor(width * scale)),
			height: Math.max(1, Math.floor(height * scale)),
			downscaled: true,
		};
	}
	function drawableToImage(drawable, srcWidth, srcHeight, opts) {
		opts = opts || {};
		if (!(srcWidth > 0) || !(srcHeight > 0)) {
			throw seamError('image-decode-failed', 'Decoded image has no dimensions.');
		}
		var fit = fitImageDims(srcWidth, srcHeight,
			opts.maxPixels || SEAM_LIMITS.maxImagePixels,
			opts.maxSide || SEAM_LIMITS.maxImageSide);
		if (fit.downscaled && opts.downscale === false) {
			throw seamError('image-too-large',
				'Image is ' + srcWidth + 'x' + srcHeight + ', over the Rust caps (' +
				SEAM_LIMITS.maxImageSide + 'px/side, ' + SEAM_LIMITS.maxImagePixels +
				' pixels), and opts.downscale is false.');
		}
		var surface = canvas2d(fit.width, fit.height);
		surface.ctx.drawImage(drawable, 0, 0, fit.width, fit.height);
		var imageData = surface.ctx.getImageData(0, 0, fit.width, fit.height);
		return {
			width: fit.width, height: fit.height, data: imageData.data,
			originalWidth: srcWidth, originalHeight: srcHeight,
			downscaled: fit.downscaled,
		};
	}
	/** PNG/JPEG/WebP/GIF/AVIF/... decode via the browser codec:
	 * createImageBitmap -> OffscreenCanvas/canvas -> ImageData shape
	 * {width,height,data} that ml imageStats/ocrLite consume directly.
	 * Accepts File/Blob/bytes/data: URL, an ImageData-like object
	 * (passed through after cap checks), or any createImageBitmap
	 * source (HTMLImageElement, ImageBitmap, ...). */
	function decodeImageBlob(input, opts) {
		opts = opts || {};
		if (input && typeof input === 'object' && input.data &&
				input.width > 0 && input.height > 0 &&
				input.data.length >= input.width * input.height * 4) {
			var fit = fitImageDims(input.width, input.height,
				opts.maxPixels || SEAM_LIMITS.maxImagePixels,
				opts.maxSide || SEAM_LIMITS.maxImageSide);
			if (fit.downscaled) {
				throw seamError('image-too-large',
					'ImageData is ' + input.width + 'x' + input.height +
					', over the Rust image caps; downscale before passing it in.');
			}
			return Promise.resolve({
				width: input.width, height: input.height, data: input.data,
				originalWidth: input.width, originalHeight: input.height,
				downscaled: false,
			});
		}
		var source;
		try {
			source = (isBlobLike(input) || input instanceof ArrayBuffer ||
				ArrayBuffer.isView(input) || typeof input === 'string')
				? inputToBlob(input, opts) : input;
		} catch (e) { return Promise.reject(e); }
		var createBitmap = opts.createImageBitmap ||
			(typeof createImageBitmap !== 'undefined' ? createImageBitmap : null);
		if (!createBitmap) {
			return Promise.reject(seamError('image-decode-unavailable',
				'createImageBitmap is not available in this browser/context, ' +
				'so PNG/JPEG cannot be decoded here.'));
		}
		return Promise.resolve()
			.then(function () { return createBitmap(source); })
			.then(function (bitmap) {
				try {
					return drawableToImage(bitmap, bitmap.width, bitmap.height, opts);
				} finally {
					if (bitmap && typeof bitmap.close === 'function') bitmap.close();
				}
			}, function (err) {
				throw seamError('image-decode-failed',
					'Browser could not decode this image (' +
					(err && err.message ? err.message : err) + ').');
			});
	}
	/** File-picker adapter: the supported file: replacement. Wires an
	 * <input type="file"> change event to handler(file, event); returns
	 * a detach function. The file never leaves the device. */
	function attachFileInput(input, handler, opts) {
		if (!input || typeof input.addEventListener !== 'function') {
			throw seamError('bad-input', 'attachFileInput needs a file input element.');
		}
		if (typeof handler !== 'function') {
			throw seamError('bad-input', 'attachFileInput needs a handler function.');
		}
		opts = opts || {};
		if (opts.accept && 'accept' in input) input.accept = opts.accept;
		var listener = function (event) {
			var files = (event.target && event.target.files) || input.files || [];
			var file = files[0];
			if (file) handler(file, event);
		};
		input.addEventListener('change', listener);
		return function detach() {
			if (typeof input.removeEventListener === 'function') {
				input.removeEventListener('change', listener);
			}
		};
	}
	/* Force-load a lazy sibling module and verify its shape. Failure is
	 * a plain error — callers below never fall back to an approximation
	 * when the real module cannot load. */
	function ensureFluencyModule() {
		return loadModule('stanpress-ai-fluency.js', 'StanPressAIFluency')
			.then(function () {
				var fluency = global.StanPressAIFluency;
				if (!fluency || !fluency.Voice || !fluency.Voice.orion ||
						!fluency.vary || !fluency.hashSeed ||
						!fluency.extractiveSummary) {
					throw seamError('module-load-failed',
						'Could not load stanpress-ai-fluency.js (Voice) next to ' +
						'this script; refusing to substitute a fallback.');
				}
					return fluency;
				});
		}
		function inspectNaturalRouteAsync(query) {
			return ensureFluencyModule().then(function (fluency) {
				if (!fluency || typeof fluency.explainRoute !== 'function') {
					throw seamError('module-load-failed',
						'Could not load the natural-route inspector from stanpress-ai-fluency.js.');
				}
				return fluency.explainRoute(String(query || ''));
			});
		}
		function ensureMlModule() {
			return loadModule('stanpress-ai-ml.js', 'StanPressAIML')
				.then(function () {
				var ml = global.StanPressAIML;
				if (!ml || !ml.imageStats || !ml.analyzeAudio) {
					throw seamError('module-load-failed',
						'Could not load stanpress-ai-ml.js next to this script.');
				}
				return ml;
			});
	}
	/** Decode + ml imageStats (+ caption scaffold, + ocrLite if
	 * opts.ocr). Returns {image, stats, caption, ocr}. */
	function analyzeImageBlob(input, opts) {
		opts = opts || {};
		return Promise.all([decodeImageBlob(input, opts), ensureMlModule()])
			.then(function (parts) {
				var image = parts[0], ml = parts[1];
				var stats = ml.imageStats(image);
				if (!stats) {
					throw seamError('image-analysis-failed',
						'Decoded image was rejected by imageStats caps.');
				}
				return {
					image: image, stats: stats,
					caption: ml.captionScaffold ? ml.captionScaffold(image, stats) : null,
					ocr: opts.ocr && ml.ocrLite ? ml.ocrLite(image) : null,
				};
			});
	}
	function ocrImageBlob(input, opts) {
		return analyzeImageBlob(input, Object.assign({}, opts, { ocr: true }))
			.then(function (result) { return result.ocr; });
	}
	/** Compressed audio (MP3/AAC/Ogg/Opus/FLAC/WAV/...) decode via
	 * WebAudio decodeAudioData -> mono mixdown {samples:[...],
	 * sampleRate, channels, durationSec, truncated}, the exact shape
	 * ml analyzeAudio/decodeWav use. No ASR is claimed (none exists in
	 * the Rust pseudo tier either). */
	function decodeAudioBlob(input, opts) {
		opts = opts || {};
		var blob;
		try { blob = inputToBlob(input, opts); }
		catch (e) { return Promise.reject(e); }
		var context = opts.audioContext || null;
		var ownContext = false;
		if (!context) {
			var Ctor = (typeof AudioContext !== 'undefined' && AudioContext) ||
				(typeof webkitAudioContext !== 'undefined' && webkitAudioContext) ||
				null;
			if (Ctor) { context = new Ctor(); ownContext = true; }
			else if (typeof OfflineAudioContext !== 'undefined') {
				context = new OfflineAudioContext(1, 1, 44100);
				ownContext = true;
			}
		}
		if (!context || typeof context.decodeAudioData !== 'function') {
			return Promise.reject(seamError('audio-decode-unavailable',
				'WebAudio decodeAudioData is not available in this ' +
				'browser/context, so compressed audio cannot be decoded here.'));
		}
		function finish(buffer) {
			var channels = buffer.numberOfChannels || 1;
			var frames = buffer.length;
			var cap = opts.maxSamples || SEAM_LIMITS.maxAudioSamples;
			var kept = Math.min(frames, cap);
			var samples = new Array(kept);
			var channelData = [];
			for (var c = 0; c < channels; c++) {
				channelData.push(buffer.getChannelData(c));
			}
			for (var i = 0; i < kept; i++) {
				var sum = 0;
				for (var ch = 0; ch < channels; ch++) sum += channelData[ch][i];
				samples[i] = sum / channels;
			}
			if (ownContext && typeof context.close === 'function') {
				try { context.close(); } catch (e) { /* already closed */ }
			}
			return {
				samples: samples, sampleRate: buffer.sampleRate,
				channels: channels, durationSec: frames / buffer.sampleRate,
				truncated: kept < frames,
			};
		}
		return blob.arrayBuffer().then(function (arrayBuffer) {
			return new Promise(function (resolve, reject) {
				var settled = false;
				function ok(buffer) { if (!settled) { settled = true; resolve(finish(buffer)); } }
				function bad(err) {
					if (!settled) {
						settled = true;
						reject(seamError('audio-decode-failed',
							'Browser could not decode this audio (' +
							(err && err.message ? err.message : err) + ').'));
					}
				}
				try {
					/* decodeAudioData detaches its input; hand it a copy.
					 * Promise form where available, callback form else. */
					var maybePromise = context.decodeAudioData(
						arrayBuffer.slice(0), ok, bad);
					if (maybePromise && typeof maybePromise.then === 'function') {
						maybePromise.then(ok, bad);
					}
				} catch (e) { bad(e); }
			});
		});
	}
	function analyzeAudioBlob(input, opts) {
		return Promise.all([decodeAudioBlob(input, opts), ensureMlModule()])
			.then(function (parts) {
				var decoded = parts[0], ml = parts[1];
				var analysis = ml.analyzeAudio(decoded.samples, decoded.sampleRate);
				if (!analysis) {
					throw seamError('audio-analysis-failed',
						'Decoded audio was too short to analyze.');
				}
				return { decoded: decoded, analysis: analysis };
			});
	}
	function waitForVideoEvent(video, eventName, timeoutMs, what) {
		return new Promise(function (resolve, reject) {
			var timer = null;
			function cleanup() {
				if (timer) clearTimeout(timer);
				if (typeof video.removeEventListener === 'function') {
					video.removeEventListener(eventName, onEvent);
					video.removeEventListener('error', onError);
				}
			}
			function onEvent() { cleanup(); resolve(); }
			function onError() {
				cleanup();
				reject(seamError('video-decode-failed',
					'Browser could not decode this video while ' + what + '.'));
			}
			video.addEventListener(eventName, onEvent);
			video.addEventListener('error', onError);
			if (isFinite(timeoutMs) && timeoutMs > 0) {
				timer = setTimeout(function () {
					cleanup();
					reject(seamError('video-timeout',
						'Timed out after ' + timeoutMs + 'ms while ' + what + '.'));
				}, timeoutMs);
			}
		});
	}
	/** Video frame extraction via <video> + canvas. Input: File/Blob/
	 * bytes/data: URL, or an http(s)/blob: URL string the caller
	 * chose. opts.count (default 8, max Rust MAX_FRAMES 64 — more is
	 * an error, not a silent clamp) or opts.times (seconds). Frames
	 * are downscaled so the sequence fits MAX_VIDEO_TOTAL_PIXELS.
	 * Returns [{width,height,data,timeSec}] for ml analyzeFrames. */
	function extractVideoFrames(input, opts) {
		opts = opts || {};
		var timeoutMs = opts.timeoutMs == null ? 15000 : opts.timeoutMs;
		var objectUrl = null;
		var src;
		try {
			if (typeof input === 'string' &&
					/^(https?:|blob:)/i.test(input.trim())) {
				src = input.trim();
			} else {
				var blob = inputToBlob(input, {
					maxBytes: opts.maxBytes == null
						? SEAM_LIMITS.maxVideoPayloadBytes : opts.maxBytes,
					type: opts.type,
				});
				if (typeof URL === 'undefined' || !URL.createObjectURL) {
					throw seamError('video-decode-unavailable',
						'URL.createObjectURL is unavailable for video decode.');
				}
				objectUrl = URL.createObjectURL(blob);
				src = objectUrl;
			}
		} catch (e) { return Promise.reject(e); }
		var video = opts.createVideoElement
			? opts.createVideoElement()
			: (typeof document !== 'undefined' && document.createElement
				? document.createElement('video') : null);
		if (!video || typeof video.addEventListener !== 'function') {
			if (objectUrl) URL.revokeObjectURL(objectUrl);
			return Promise.reject(seamError('video-decode-unavailable',
				'No <video> element available in this browser/context.'));
		}
		video.muted = true;
		video.playsInline = true;
		video.preload = 'auto';
		if (opts.crossOrigin) video.crossOrigin = opts.crossOrigin;
		function cleanup() {
			try { if (video.pause) video.pause(); } catch (e) { /* noop */ }
			try {
				video.removeAttribute && video.removeAttribute('src');
				if (video.load) video.load();
			} catch (e) { /* noop */ }
			if (objectUrl && typeof URL !== 'undefined' && URL.revokeObjectURL) {
				URL.revokeObjectURL(objectUrl);
			}
		}
		var metadataReady = (video.readyState >= 1 && video.videoWidth > 0)
			? Promise.resolve()
			: waitForVideoEvent(video, 'loadedmetadata', timeoutMs,
				'loading video metadata');
		video.src = src;
		return metadataReady.then(function () {
			var duration = video.duration;
			var times;
			if (Array.isArray(opts.times) && opts.times.length) {
				times = opts.times.slice();
			} else {
				var count = opts.count == null ? 8 : opts.count;
				if (!Number.isInteger(count) || count < 1) {
					throw seamError('bad-input', 'opts.count must be a positive integer.');
				}
				if (!isFinite(duration) || duration <= 0) {
					throw seamError('video-decode-failed',
						'Video duration is unknown, so frame times cannot be ' +
						'chosen; pass opts.times explicitly.');
				}
				times = [];
				for (var i = 0; i < count; i++) {
					/* Midpoints of equal slices; avoid t=duration exactly. */
					times.push(Math.min(duration * (i + 0.5) / count,
						Math.max(0, duration - 0.001)));
				}
			}
			if (times.length > SEAM_LIMITS.maxFrames) {
				throw seamError('too-many-frames',
					'Requested ' + times.length + ' frames, over the Rust ' +
					'MAX_FRAMES cap of ' + SEAM_LIMITS.maxFrames + '.');
			}
			var perFramePixels = Math.floor(
				SEAM_LIMITS.maxVideoTotalPixels / times.length);
			var frames = [];
			var chain = Promise.resolve();
			times.forEach(function (time) {
				chain = chain.then(function () {
					var seeked = waitForVideoEvent(video, 'seeked', timeoutMs,
						'seeking to ' + time + 's');
					video.currentTime = time;
					return seeked.then(function () {
						var frame = drawableToImage(video,
							video.videoWidth, video.videoHeight,
							{ maxPixels: perFramePixels });
						frame.timeSec = time;
						frames.push(frame);
					});
				});
			});
			return chain.then(function () { return frames; });
		}).then(function (frames) {
			cleanup();
			return frames;
		}, function (err) {
			cleanup();
			throw err;
		});
	}
	function analyzeVideoBlob(input, opts) {
		return Promise.all([extractVideoFrames(input, opts), ensureMlModule()])
			.then(function (parts) {
				var frames = parts[0], ml = parts[1];
				if (frames.length < 2) {
					throw seamError('video-analysis-failed',
						'analyzeFrames needs at least 2 frames; request more.');
				}
				var analysis = ml.analyzeFrames(frames);
				if (!analysis) {
					throw seamError('video-analysis-failed',
						'Extracted frames were rejected by analyzeFrames caps.');
				}
				return { frames: frames, analysis: analysis };
			});
	}
	/** Editor/file-picker dispatch by MIME type or extension. */
	function analyzeMediaFile(file, opts) {
		opts = opts || {};
		var type = (file && file.type) || opts.type || '';
		var name = ((file && file.name) || '').toLowerCase();
		if (/^image\//.test(type) || /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/.test(name)) {
			return analyzeImageBlob(file, opts).then(function (r) {
				return Object.assign({ kind: 'image' }, r);
			});
		}
		if (/^audio\//.test(type) || /\.(mp3|m4a|aac|ogg|oga|opus|flac|wav|webm)$/.test(name)) {
			return analyzeAudioBlob(file, opts).then(function (r) {
				return Object.assign({ kind: 'audio' }, r);
			});
		}
		if (/^video\//.test(type) || /\.(mp4|m4v|mov|webm|ogv)$/.test(name)) {
			return analyzeVideoBlob(file, opts).then(function (r) {
				return Object.assign({ kind: 'video' }, r);
			});
		}
		return Promise.reject(seamError('unsupported-media',
			'Cannot tell whether "' + (name || type || 'this file') +
			'" is image, audio, or video.'));
	}
	/* ---------------- fetch seams (caller-chosen URLs only) -------- */
	/** Mirror of ml/Rust valid_url: http(s) with a dot in the host. */
	function validHttpUrl(value) {
		var s = String(value || '').trim();
		if (!/^https?:\/\//i.test(s)) return false;
		var rest = s.split('://')[1] || '';
		return rest.indexOf('.') !== -1 && !/\s/.test(rest);
	}
	function fetchWithTimeout(url, init, opts) {
		opts = opts || {};
		var fetchImpl = opts.fetchImpl ||
			(typeof fetch !== 'undefined' ? fetch : null);
		if (!fetchImpl) {
			return Promise.reject(seamError('fetch-unavailable',
				'fetch is not available in this browser/context.'));
		}
		var timeoutMs = opts.timeoutMs == null ? 15000 : opts.timeoutMs;
		var controller = null;
		var timer = null;
		var requestInit = Object.assign({}, init || {});
		if (isFinite(timeoutMs) && timeoutMs > 0 &&
				typeof AbortController !== 'undefined' && !requestInit.signal) {
			controller = new AbortController();
			requestInit.signal = controller.signal;
			timer = setTimeout(function () { controller.abort(); }, timeoutMs);
		}
		return Promise.resolve()
			.then(function () { return fetchImpl(url, requestInit); })
			.then(function (response) {
				if (timer) clearTimeout(timer);
				return response;
			}, function (err) {
				if (timer) clearTimeout(timer);
				if (err && (err.name === 'AbortError' ||
						(controller && controller.signal.aborted))) {
					throw seamError('fetch-timeout',
						'Request to ' + url + ' timed out after ' + timeoutMs + 'ms.');
				}
				/* Browsers collapse CORS, DNS, and offline failures into
				 * an opaque TypeError; say so plainly instead of guessing. */
				throw seamError('fetch-failed',
					'Could not fetch ' + url + ' (' +
					(err && err.message ? err.message : err) + '). On static ' +
					'hosting this is usually CORS (the target must send ' +
					'Access-Control-Allow-Origin), a network failure, or the ' +
					'URL being unreachable from this browser.');
			});
	}
	/** Fetch one caller-chosen http(s) URL to readable text. */
	function fetchUrlText(url, opts) {
		opts = opts || {};
		if (!validHttpUrl(url)) {
			return Promise.reject(seamError('bad-url',
				'Only http(s) URLs with a dotted host can be fetched: ' + url));
		}
		var maxBytes = opts.maxBytes == null
			? SEAM_LIMITS.maxPayloadBytes : opts.maxBytes;
		return fetchWithTimeout(url, {
			method: 'GET',
			headers: Object.assign(
				{ Accept: 'text/html, text/plain, */*;q=0.5' }, opts.headers || {}),
			credentials: opts.credentials || 'omit',
			redirect: 'follow',
		}, opts).then(function (response) {
			if (!response.ok) {
				throw seamError('fetch-http-error',
					'Fetching ' + url + ' returned HTTP ' + response.status +
					(response.statusText ? ' ' + response.statusText : '') + '.');
			}
			var declared = Number(response.headers &&
				response.headers.get && response.headers.get('content-length'));
			if (isFinite(maxBytes) && declared > maxBytes) {
				throw seamError('payload-too-large',
					'Response from ' + url + ' declares ' + declared +
					' bytes, over the ' + maxBytes + '-byte cap.');
			}
			return response.text().then(function (body) {
				if (isFinite(maxBytes) && body.length > maxBytes) {
					throw seamError('payload-too-large',
						'Response from ' + url + ' is over the ' + maxBytes +
						'-byte cap.');
				}
				var contentType = (response.headers && response.headers.get &&
					response.headers.get('content-type')) || '';
				var isHtml = /html/i.test(contentType) || /^\s*</.test(body);
				return {
					url: response.url || url,
					title: isHtml ? extractTitle(body, url) : url,
					text: isHtml ? htmlToText(body) : body.trim(),
					contentType: contentType, status: response.status,
				};
			});
		});
	}
	/** pseudo_tools fetch_and_summarize over browser fetch: fetch bodies
	 * for results lacking them (failures keep the snippet, counted and
	 * reported), then summarize via ml apiSummarizeWeb (claim-evidence
	 * pipeline). Results: [{title,url,snippet,body}] or [title,url,
	 * snippet,body] rows. opts.fetcher(url)->Promise<string> overrides
	 * the fetch adapter (the Rust Fetcher trait seam). */
	function fetchAndSummarize(query, results, opts) {
		opts = opts || {};
		var rows = (results || []).map(function (row) {
			return Array.isArray(row)
				? { title: row[0] || '', url: row[1] || '',
					snippet: row[2] || '', body: row[3] || '' }
				: { title: row.title || '', url: row.url || '',
					snippet: row.snippet || '', body: row.body || '' };
		});
		var fetchedOk = 0, fetchedFailed = 0, failures = [];
		var chain = Promise.resolve();
		rows.forEach(function (row, index) {
			chain = chain.then(function () {
				if (row.body || !validHttpUrl(row.url)) return null;
				var fetching = opts.fetcher
					? Promise.resolve().then(function () { return opts.fetcher(row.url); })
						.then(function (html) { return htmlToText(html); })
					: fetchUrlText(row.url, opts).then(function (page) {
						if (!row.title) row.title = page.title;
						return page.text;
					});
				return fetching.then(function (text) {
					row.body = text;
					fetchedOk++;
				}, function (err) {
					fetchedFailed++;
					failures.push({ url: row.url,
						error: err && err.message ? err.message : String(err) });
				}).then(function () {
					if (opts.onProgress) {
						opts.onProgress({ index: index, total: rows.length,
							fetchedOk: fetchedOk, fetchedFailed: fetchedFailed });
					}
				});
			});
		});
		return chain.then(function () {
			if (typeof opts.summarizer === 'function') {
				return Promise.resolve(opts.summarizer(query, rows,
					opts.maxSentences || 5));
			}
			return ensureMlModule().then(function (ml) {
				var out = ml.apiSummarizeWeb(query, rows, opts.maxSentences || 5);
				var parsed = null;
				try { parsed = JSON.parse(out.json); } catch (e) { parsed = null; }
				if (!parsed || parsed.declined) return null;
				return {
					text: parsed.summary, sentences: parsed.sentences,
					sourcesUsed: parsed.sources_used,
					duplicatesDropped: parsed.duplicates_dropped,
					contradictions: parsed.contradictions,
					claimEvidence: parsed.claim_evidence,
					mechanism: out.mechanism,
				};
			});
		}).then(function (summary) {
			return {
				summary: summary, fetchedOk: fetchedOk,
				fetchedFailed: fetchedFailed, failures: failures,
				results: rows,
			};
		});
	}
	/** Force-load fluency and use its extractiveSummary (conversational
	 * mean-TF, verbatim) — no core TF+HDC+CfC variant, no fallback: if
	 * fluency cannot load this rejects with a plain error. */
	function summarizeAsync(text, maxSentences, opts) {
		opts = opts || {};
		return ensureFluencyModule().then(function (fluency) {
			var plain = htmlToText(text);
			var summary = fluency.extractiveSummary(plain, maxSentences || 3);
			if (summary) return summary;
			/* Fewer than 2 qualifying sentences: the text itself is the
			 * summary (fluency returns null by design there). */
			return plain.replace(/\s+/g, ' ').trim();
		});
	}
	function summarizeUrl(url, opts) {
		opts = opts || {};
		return fetchUrlText(url, opts).then(function (page) {
			return summarizeAsync(page.text, opts.maxSentences || 3, opts)
				.then(function (summary) {
					return { url: page.url, title: page.title, summary: summary };
				});
		});
	}
	/** Force-load fluency Voice (+ ml) and only then finalize, so the
	 * brain bottleneck always varies with the real Voice — the local
	 * deterministic vary in ml is never used on this path, and a load
	 * failure rejects instead of approximating. opts.brain reuses an
	 * existing MlBrain instance. */
	function finalizeAnswerAsync(query, raw, mechanism, confidence, opts) {
		opts = opts || {};
		return Promise.all([ensureFluencyModule(), ensureMlModule()])
			.then(function (parts) {
				var ml = parts[1];
				var brain = opts.brain || new ml.MlBrain();
				var result = brain.finalizeAnswer(query, raw, mechanism, confidence);
				if (result.varySource === 'local') {
					throw seamError('voice-unavailable',
						'Fluency Voice was loaded but finalize still used the ' +
						'local vary; refusing the fallback result.');
				}
				/* Phase-2 code verification on the finalized
				 * answer (bounded, fail-closed label attached
				 * to attribution/proof; Titans trace only on
				 * 'verified'). No code block = unchanged. */
				var verifier = (brain.core &&
					brain.core.verifyCodeAnswer)
					? brain.core : brain;
				if (!extractCodeBlocks(result.text).length ||
						!verifier.verifyCodeAnswer) return result;
				return verifier.verifyCodeAnswer(result.text,
					opts.codeVerify || {}).then(function (v) {
					return attachCodeVerification(result, v);
				});
			});
	}
	/* ------------- MCP / api execution transport (fetch) ------------ */
	/** JSON-RPC transport for ml McpCatalog: POSTs the request JSON to
	 * a USER-CONFIGURED endpoint (required — there is no default MCP
	 * server on static hosting) and resolves the response JSON text.
	 * opts.headers carries any user-supplied auth; opts.timeoutMs
	 * bounds each call. Errors are plain: HTTP status, timeout,
	 * CORS/network, or non-JSON response. */
	function createMcpFetchTransport(endpoint, opts) {
		opts = opts || {};
		if (!endpoint || typeof endpoint !== 'string' || !validHttpUrl(endpoint)) {
			throw seamError('endpoint-required',
				'An MCP endpoint URL must be configured by the user ' +
				'(http(s)://host/...); Orion-Synthexis ships no default server.');
		}
		var transport = function (requestJson) {
			return fetchWithTimeout(endpoint, {
				method: 'POST',
				headers: Object.assign({
					'Content-Type': 'application/json',
					Accept: 'application/json',
				}, opts.headers || {}),
				body: typeof requestJson === 'string'
					? requestJson : JSON.stringify(requestJson),
				credentials: opts.credentials || 'omit',
			}, opts).then(function (response) {
				return response.text().then(function (body) {
					if (!response.ok) {
						throw seamError('mcp-http-error',
							'MCP endpoint ' + endpoint + ' returned HTTP ' +
							response.status + ': ' + truncateSafe(body, 200));
					}
					try { JSON.parse(body); }
					catch (e) {
						throw seamError('mcp-bad-response',
							'MCP endpoint ' + endpoint +
							' did not return JSON: ' + truncateSafe(body, 200));
					}
					return body;
				});
			});
		};
		transport.endpoint = endpoint;
		return transport;
	}
	/** Async McpCatalog.executePlan over a fetch transport (or an
	 * endpoint string, or any async transport function). Same
	 * semantics as the sync ml version: $prev substitution, schema
	 * validation, per-step verification, router stats recorded. */
	function executeMcpPlanAsync(catalog, plan, endpointOrTransport, opts) {
		opts = opts || {};
		var transport = typeof endpointOrTransport === 'function'
			? endpointOrTransport
			: createMcpFetchTransport(endpointOrTransport, opts);
		if (!catalog || !catalog.buildCall || !catalog.parseCallResult) {
			return Promise.reject(seamError('bad-input',
				'executeMcpPlanAsync needs an ml McpCatalog instance.'));
		}
		if (!plan || !plan.steps || !plan.steps.length) {
			return Promise.reject(new Error('empty plan'));
		}
		if (plan.missing && plan.missing.length) {
			return Promise.reject(new Error(
				'missing slots: ' + plan.missing.join(', ')));
		}
		var prev = '';
		var outputs = [];
		var chain = Promise.resolve();
		plan.steps.forEach(function (step) {
			chain = chain.then(function () {
				var call = JSON.parse(JSON.stringify(step));
				call.args = (call.args || []).map(function (pair) {
					return [pair[0], pair[1] === '$prev' ? prev : pair[1]];
				});
				var spec = catalog.router.spec(call.tool);
				var ml = global.StanPressAIML;
				if (spec && ml && ml.validateToolCall) {
					var errs = ml.validateToolCall(spec, call).filter(function (e) {
						return e.indexOf('unknown argument') === -1;
					});
					if (errs.length) {
						throw new Error('validation: ' + errs.join('; '));
					}
				}
				return Promise.resolve()
					.then(function () { return transport(catalog.buildCall(call)); })
					.then(function (response) {
						var parsed;
						try {
							parsed = catalog.parseCallResult(call.tool, response);
						} catch (e) {
							catalog.router.record(call.tool, false);
							throw e;
						}
						if (!parsed.verified) {
							catalog.router.record(call.tool, false);
							throw new Error(call.tool +
								' result failed verification: ' +
								truncateSafe(parsed.text, 120));
						}
						catalog.router.record(call.tool, true);
						prev = parsed.text;
						outputs.push(parsed.text);
					}, function (err) {
						catalog.router.record(call.tool, false);
						throw err;
					});
			});
		});
		return chain.then(function () { return outputs; });
	}
	/** Generic api_* execution seam: POST a JSON payload to a
	 * user-configured endpoint and resolve the parsed JSON response.
	 * No default endpoint; plain HTTP/timeout/CORS errors. */
	function postJsonToEndpoint(endpoint, payload, opts) {
		opts = opts || {};
		if (!endpoint || typeof endpoint !== 'string' || !validHttpUrl(endpoint)) {
			return Promise.reject(seamError('endpoint-required',
				'An api endpoint URL must be configured by the user ' +
				'(http(s)://host/...); Orion-Synthexis ships no default server.'));
		}
		return fetchWithTimeout(endpoint, {
			method: 'POST',
			headers: Object.assign({
				'Content-Type': 'application/json',
				Accept: 'application/json',
			}, opts.headers || {}),
			body: typeof payload === 'string' ? payload : JSON.stringify(payload),
			credentials: opts.credentials || 'omit',
		}, opts).then(function (response) {
			return response.text().then(function (body) {
				if (!response.ok) {
					throw seamError('api-http-error',
						'Endpoint ' + endpoint + ' returned HTTP ' +
						response.status + ': ' + truncateSafe(body, 200));
				}
				try { return JSON.parse(body); }
				catch (e) {
					throw seamError('api-bad-response',
						'Endpoint ' + endpoint + ' did not return JSON: ' +
						truncateSafe(body, 200));
				}
			});
		});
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
		if (title) title = capFirst(title);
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
		function cap(w) { return capFirst(w); }
	}

	/* --------------------------------- calculator grounding */
	/* STANBEYOND Labs Calculator engines, embedded verbatim from
	 * Stanley's calculator (calc-engine.js / tools-engine.js /
	 * diff-engine.js; module.exports tails removed, logic
	 * unchanged) so grounding runs in core on every answer with no
	 * lazy load. See CalculatorGrounding below the engines. */

/* calc-engine.js — pure expression parser for the Advanced Calculator.
 * No DOM, no eval(). Recursive descent with implicit multiplication,
 * scientific functions, degree/radian trig, factorial (incl. gamma).
 * Works in browser (inline) and Node (module.exports) for testing.
 */

var CalcEngine = (function () {
  var FUNCTIONS = {
    sin: 1, cos: 1, tan: 1, asin: 1, acos: 1, atan: 1,
    sqrt: 1, cbrt: 1, ln: 1, log: 1, log2: 1, exp: 1,
    abs: 1, floor: 1, ceil: 1, round: 1, ncr: 1, npr: 1, gcd: 1, lcm: 1, gamma: 1
  };
  var CONSTANTS = { pi: Math.PI, e: Math.E, tau: Math.PI * 2, phi: (1 + Math.sqrt(5)) / 2 };

  var angleMode = 'deg'; // 'deg' | 'rad'

  function setAngleMode(m) { angleMode = (m === 'rad') ? 'rad' : 'deg'; }
  function getAngleMode() { return angleMode; }

  function trig(fn, x) {
    var rad = angleMode === 'deg' ? x * Math.PI / 180 : x;
    return fn(rad);
  }
  function invTrig(fn, x) {
    var r = fn(x);
    if (isNaN(r)) throw new Error('domain error');
    return angleMode === 'deg' ? r * 180 / Math.PI : r;
  }

  function applyFunc(name, args) {
    function need(n) { if (args.length !== n) throw new Error(name + ' needs ' + n + ' argument(s)'); }
    var x = args[0];
    switch (name) {
      case 'sin': need(1); return trig(Math.sin, x);
      case 'cos': need(1); return trig(Math.cos, x);
      case 'tan': need(1); return trig(Math.tan, x);
      case 'asin': need(1); if (x < -1 || x > 1) throw new Error('domain error'); return invTrig(Math.asin, x);
      case 'acos': need(1); if (x < -1 || x > 1) throw new Error('domain error'); return invTrig(Math.acos, x);
      case 'atan': need(1); return invTrig(Math.atan, x);
      case 'sqrt': need(1); if (x < 0) throw new Error('sqrt of negative'); return Math.sqrt(x);
      case 'cbrt': need(1); return Math.cbrt(x);
      case 'ln': need(1); if (x <= 0) throw new Error('ln of non-positive'); return Math.log(x);
      case 'log': need(1); if (x <= 0) throw new Error('log of non-positive'); return Math.log10(x);
      case 'log2': need(1); if (x <= 0) throw new Error('log2 of non-positive'); return Math.log2(x);
      case 'exp': need(1); return Math.exp(x);
      case 'abs': need(1); return Math.abs(x);
      case 'floor': need(1); return Math.floor(x);
      case 'ceil': need(1); return Math.ceil(x);
      case 'round': need(1); return Math.round(x);
      case 'ncr': need(2); return nCr(args[0], args[1]);
      case 'npr': need(2); return nPr(args[0], args[1]);
      case 'gcd': need(2); return gcd(args[0], args[1]);
      case 'lcm': need(2); return lcm(args[0], args[1]);
      case 'gamma': need(1); if (x <= 0 && Math.abs(x - Math.round(x)) < 1e-12) throw new Error('gamma pole'); return gamma(x);
      default: throw new Error('unknown function: ' + name);
    }
  }

  function isInt(x) { return isFinite(x) && Math.abs(x - Math.round(x)) < 1e-9; }
  function nCr(n, k) {
    if (!isInt(n) || !isInt(k)) throw new Error('ncr needs integers');
    n = Math.round(n); k = Math.round(k);
    if (k < 0 || k > n || n < 0) throw new Error('ncr domain error');
    k = Math.min(k, n - k);
    var r = 1;
    for (var i = 1; i <= k; i++) r = r * (n - k + i) / i;
    return Math.round(r);
  }
  function nPr(n, k) {
    if (!isInt(n) || !isInt(k)) throw new Error('npr needs integers');
    n = Math.round(n); k = Math.round(k);
    if (k < 0 || k > n || n < 0) throw new Error('npr domain error');
    var r = 1;
    for (var i = 0; i < k; i++) r *= (n - i);
    return r;
  }
  function gcd(a, b) {
    if (!isInt(a) || !isInt(b)) throw new Error('gcd needs integers');
    a = Math.abs(Math.round(a)); b = Math.abs(Math.round(b));
    while (b) { var t = a % b; a = b; b = t; }
    return a;
  }
  function lcm(a, b) {
    var g = gcd(a, b);
    if (g === 0) return 0;
    return Math.abs(Math.round(a) * Math.round(b)) / g;
  }

  // Lanczos approximation of the gamma function (for non-integer factorial)
  function gamma(z) {
    var p = [0.99999999999980993, 676.5203681218851, -1259.1392167224028,
      771.32342877765313, -176.61502916214059, 12.507343278686905,
      -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
    z -= 1;
    var x = p[0];
    for (var i = 1; i < 9; i++) x += p[i] / (z + i);
    var t = z + 7.5;
    return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
  }

  function factorial(n) {
    if (n < 0) throw new Error('factorial of negative');
    if (n > 170) throw new Error('factorial overflow');
    if (Math.abs(n - Math.round(n)) < 1e-12) {
      n = Math.round(n);
      var r = 1;
      for (var i = 2; i <= n; i++) r *= i;
      return r;
    }
    return gamma(n + 1);
  }

  function isDigit(c) { return c >= '0' && c <= '9'; }
  function isAlpha(c) { return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'); }

  function tokenize(src, vars) {
    vars = vars || {};
    var tokens = [], i = 0, n = src.length;
    while (i < n) {
      var c = src[i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
      if (isDigit(c) || (c === '.' && i + 1 < n && isDigit(src[i + 1]))) {
        var j = i, dot = false;
        while (j < n && (isDigit(src[j]) || (src[j] === '.' && !dot))) {
          if (src[j] === '.') dot = true;
          j++;
        }
        if (j < n && (src[j] === 'e' || src[j] === 'E')) {
          var k = j + 1;
          if (k < n && (src[k] === '+' || src[k] === '-')) k++;
          if (k < n && isDigit(src[k])) {
            j = k;
            while (j < n && isDigit(src[j])) j++;
          }
        }
        tokens.push({ t: 'num', v: parseFloat(src.slice(i, j)) });
        if (j < n && src[j] === '.') throw new Error('invalid number');
        i = j; continue;
      }
      if (isAlpha(c)) {
        var m = i;
        while (m < n && isAlpha(src[m])) m++;
        var word = src.slice(i, m).toLowerCase();
        if (word in FUNCTIONS) tokens.push({ t: 'fn', v: word });
        else if (word in CONSTANTS) tokens.push({ t: 'num', v: CONSTANTS[word] });
        else if (word in vars) tokens.push({ t: 'num', v: vars[word] });
        else throw new Error('unknown identifier: ' + word);
        i = m; continue;
      }
      if (c === '+' || c === '-' || c === '*' || c === '/' || c === '%' ||
          c === '^' || c === '!' || c === '(' || c === ')' || c === ',') {
        tokens.push({ t: 'op', v: c }); i++; continue;
      }
      if (c === '×') { tokens.push({ t: 'op', v: '*' }); i++; continue; }
      if (c === '÷') { tokens.push({ t: 'op', v: '/' }); i++; continue; }
      if (c === '−') { tokens.push({ t: 'op', v: '-' }); i++; continue; }
      if (c === '√') { tokens.push({ t: 'fn', v: 'sqrt' }); i++; continue; }
      if (c === 'π') { tokens.push({ t: 'num', v: Math.PI }); i++; continue; }
      throw new Error('unexpected character: ' + c);
    }
    // implicit multiplication: 2pi, 2(3+4), (2)(3), 2sin(30), )(
    var out = [];
    for (var k2 = 0; k2 < tokens.length; k2++) {
      out.push(tokens[k2]);
      var a = tokens[k2], b = tokens[k2 + 1];
      if (!b) break;
      var aEnd = a.t === 'num' || (a.t === 'op' && (a.v === ')' || a.v === '!'));
      var bStart = b.t === 'num' || b.t === 'fn' || (b.t === 'op' && b.v === '(');
      if (aEnd && bStart) out.push({ t: 'op', v: '*' });
    }
    return out;
  }

  function parse(tokens) {
    var pos = 0;
    function peek() { return tokens[pos]; }
    function next() { return tokens[pos++]; }
    function expectOp(v) {
      var t = next();
      if (!t || t.t !== 'op' || t.v !== v) throw new Error('expected "' + v + '"');
    }
    function expression() {
      var v = term();
      while (peek() && peek().t === 'op' && (peek().v === '+' || peek().v === '-')) {
        var op = next().v, r = term();
        v = op === '+' ? v + r : v - r;
      }
      return v;
    }
    function term() {
      var v = factor();
      while (peek() && peek().t === 'op' && (peek().v === '*' || peek().v === '/' || peek().v === '%')) {
        var op = next().v, r = factor();
        if (op === '*') v *= r;
        else if (op === '/') {
          if (r === 0) throw new Error('division by zero');
          v /= r;
        } else v %= r;
      }
      return v;
    }
    function factor() {
      return unary();
    }
    function unary() {
      if (peek() && peek().t === 'op' && (peek().v === '+' || peek().v === '-')) {
        var op = next().v, v = unary();
        return op === '-' ? -v : v;
      }
      return power();
    }
    // power binds tighter than unary minus: -3^2 = -(3^2)
    function power() {
      var v = postfix();
      if (peek() && peek().t === 'op' && peek().v === '^') {
        next();
        v = Math.pow(v, unary()); // right-associative, exponent may be signed
      }
      return v;
    }
    function postfix() {
      var v = primary();
      while (peek() && peek().t === 'op' && peek().v === '!') {
        next();
        v = factorial(v);
      }
      return v;
    }
    function primary() {
      var t = next();
      if (!t) throw new Error('unexpected end of expression');
      if (t.t === 'num') return t.v;
      if (t.t === 'fn') {
        expectOp('(');
        var args = [expression()];
        while (peek() && peek().t === 'op' && peek().v === ',') { next(); args.push(expression()); }
        expectOp(')');
        return applyFunc(t.v, args);
      }
      if (t.t === 'op' && t.v === '(') {
        var w = expression();
        expectOp(')');
        return w;
      }
      throw new Error('unexpected token');
    }
    var v = expression();
    if (pos < tokens.length) throw new Error('unexpected trailing input');
    return v;
  }

  function evaluate(src, vars) {
    if (!src || !src.trim()) throw new Error('empty expression');
    return parse(tokenize(src, vars));
  }

  function formatResult(v) {
    if (typeof v !== 'number' || !isFinite(v)) throw new Error('result is not finite');
    if (Object.is(v, -0)) v = 0;
    if (v !== 0 && (Math.abs(v) >= 1e15 || Math.abs(v) < 1e-9)) {
      return v.toExponential(8).replace(/(\.\d*?)0+e/, '$1e').replace(/\.e/, 'e');
    }
    return String(parseFloat(v.toPrecision(12)));
  }

  return {
    evaluate: evaluate,
    formatResult: formatResult,
    setAngleMode: setAngleMode,
    getAngleMode: getAngleMode
  };
})();

/* diff-engine.js — symbolic differentiation of single-variable expressions.
 * Standalone: own tokenizer -> AST -> diff rules -> simplifier -> stringifier.
 * No DOM. Node-testable. Verify via numeric differentiation (see test).
 */
var DiffEngine = (function () {

  var FN1 = { sin: 1, cos: 1, tan: 1, asin: 1, acos: 1, atan: 1, sqrt: 1, cbrt: 1, ln: 1, log: 1, log2: 1, exp: 1, abs: 1 };

  function isD(c) { return c >= '0' && c <= '9'; }
  function isA(c) { return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'); }

  function tokenize(src) {
    var T = [], i = 0, n = src.length;
    while (i < n) {
      var c = src[i];
      if (c === ' ' || c === '\t') { i++; continue; }
      if (isD(c) || (c === '.' && i + 1 < n && isD(src[i + 1]))) {
        var j = i, dot = false;
        while (j < n && (isD(src[j]) || (src[j] === '.' && !dot))) { if (src[j] === '.') dot = true; j++; }
        T.push({ t: 'n', v: parseFloat(src.slice(i, j)) }); i = j; continue;
      }
      if (isA(c)) {
        var m = i; while (m < n && isA(src[m])) m++;
        var w = src.slice(i, m).toLowerCase(); i = m;
        if (w === 'x') { T.push({ t: 'x' }); continue; }
        if (w === 'pi') { T.push({ t: 'n', v: Math.PI }); continue; }
        if (w === 'e' && !(i < n && isA(src[i]))) { T.push({ t: 'n', v: Math.E }); continue; }
        if (w in FN1) { T.push({ t: 'f', v: w }); continue; }
        throw new Error('unknown identifier: ' + w + ' (only x allowed as variable)');
      }
      if ('+-*/^!(),'.indexOf(c) >= 0) { T.push({ t: 'o', v: c }); i++; continue; }
      if (c === '×') { T.push({ t: 'o', v: '*' }); i++; continue; }
      if (c === '÷') { T.push({ t: 'o', v: '/' }); i++; continue; }
      if (c === '−') { T.push({ t: 'o', v: '-' }); i++; continue; }
      throw new Error('unexpected character: ' + c);
    }
    return T;
  }

  // node constructors
  function N(v) { return { t: 'n', v: v }; }
  function V() { return { t: 'x' }; }

  function parse(T) {
    var p = 0;
    function pk() { return T[p]; }
    function nx() { return T[p++]; }
    function exO(v) { var t = nx(); if (!t || t.t !== 'o' || t.v !== v) throw new Error('expected "' + v + '"'); }
    function expr() {
      var v = term();
      while (pk() && pk().t === 'o' && (pk().v === '+' || pk().v === '-')) {
        var o = nx().v, r = term();
        v = o === '+' ? { t: 'add', l: v, r: r } : { t: 'sub', l: v, r: r };
      }
      return v;
    }
    function term() {
      var v = unary();
      while (pk() && pk().t === 'o' && (pk().v === '*' || pk().v === '/')) {
        var o = nx().v, r = unary();
        v = o === '*' ? { t: 'mul', l: v, r: r } : { t: 'div', l: v, r: r };
      }
      return v;
    }
    function unary() {
      if (pk() && pk().t === 'o' && (pk().v === '+' || pk().v === '-')) {
        var o = nx().v, v = unary();
        return o === '-' ? { t: 'neg', x: v } : v;
      }
      return power();
    }
    function power() {
      var v = prim();
      if (pk() && pk().t === 'o' && pk().v === '^') { nx(); v = { t: 'pow', l: v, r: unary() }; }
      return v;
    }
    function prim() {
      var t = nx();
      if (!t) throw new Error('unexpected end');
      if (t.t === 'n') return N(t.v);
      if (t.t === 'x') return V();
      if (t.t === 'f') { exO('('); var v = expr(); exO(')'); return { t: 'fn', f: t.v, x: v }; }
      if (t.t === 'o' && t.v === '(') { var w = expr(); exO(')'); return w; }
      throw new Error('unexpected token');
    }
    var v = expr();
    if (p < T.length) throw new Error('unexpected trailing input');
    return v;
  }

  function isNum(nd, v) { return nd.t === 'n' && (v === undefined || nd.v === v); }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  function diff(nd, ST) {
    function rec(n) { return diff(n, ST); }
    function say(rule) { if (ST) ST.push({ rule: rule, expr: str(nd, 0) }); }
    switch (nd.t) {
      case 'n': return N(0);
      case 'x': return N(1);
      case 'add': say('Sum rule'); return { t: 'add', l: rec(nd.l), r: rec(nd.r) };
      case 'sub': say('Difference rule'); return { t: 'sub', l: rec(nd.l), r: rec(nd.r) };
      case 'neg': say('Constant multiple'); return { t: 'neg', x: rec(nd.x) };
      case 'mul': say('Product rule'); return { t: 'add', l: { t: 'mul', l: rec(nd.l), r: nd.r }, r: { t: 'mul', l: nd.l, r: rec(nd.r) } };
      case 'div': say('Quotient rule'); return {
        t: 'div',
        l: { t: 'sub', l: { t: 'mul', l: rec(nd.l), r: nd.r }, r: { t: 'mul', l: nd.l, r: rec(nd.r) } },
        r: { t: 'pow', l: nd.r, r: N(2) }
      };
      case 'pow': {
        var dl = rec(nd.l), dr = rec(nd.r);
        if (isNum(nd.r)) { say('Power rule + chain rule'); // power rule: n*u^(n-1)*du
          return { t: 'mul', l: { t: 'mul', l: nd.r, r: { t: 'pow', l: nd.l, r: N(nd.r.v - 1) } }, r: dl }; }
        if (isNum(nd.l)) { say('Exponential rule'); // exponential: a^v*ln(a)*dv
          return { t: 'mul', l: { t: 'mul', l: nd, r: { t: 'fn', f: 'ln', x: nd.l } }, r: dr }; }
        // general: u^v * (dv*ln(u) + v*du/u)
        return {
          t: 'mul', l: nd,
          r: { t: 'add', l: { t: 'mul', l: dr, r: { t: 'fn', f: 'ln', x: nd.l } }, r: { t: 'mul', l: nd.r, r: { t: 'div', l: dl, r: nd.l } } }
        };
      }
      case 'fn': {
        var x = nd.x, dx = rec(x);
        say('Chain rule on ' + nd.f);
        function chain(inner) { return { t: 'mul', l: inner, r: dx }; }
        switch (nd.f) {
          case 'sin': say('Standard form: sin(ax+b)'); return chain({ t: 'fn', f: 'cos', x: x });
          case 'cos': say('Standard form: cos(ax+b)'); return { t: 'neg', x: chain({ t: 'fn', f: 'sin', x: x }) };
          case 'tan': say('Standard form: tan(ax+b)'); return chain({ t: 'add', l: N(1), r: { t: 'pow', l: { t: 'fn', f: 'tan', x: x }, r: N(2) } });
          case 'asin': return chain({ t: 'div', l: N(1), r: { t: 'fn', f: 'sqrt', x: { t: 'sub', l: N(1), r: { t: 'pow', l: x, r: N(2) } } } });
          case 'acos': return { t: 'neg', x: chain({ t: 'div', l: N(1), r: { t: 'fn', f: 'sqrt', x: { t: 'sub', l: N(1), r: { t: 'pow', l: x, r: N(2) } } } }) };
          case 'atan': return chain({ t: 'div', l: N(1), r: { t: 'add', l: N(1), r: { t: 'pow', l: x, r: N(2) } } });
          case 'exp': say('Standard form: exp(ax+b)'); return chain({ t: 'fn', f: 'exp', x: x });
          case 'ln': return { t: 'div', l: dx, r: x };
          case 'log': return { t: 'div', l: dx, r: { t: 'mul', l: x, r: { t: 'fn', f: 'ln', x: N(10) } } };
          case 'log2': return { t: 'div', l: dx, r: { t: 'mul', l: x, r: { t: 'fn', f: 'ln', x: N(2) } } };
          case 'sqrt': return { t: 'div', l: dx, r: { t: 'mul', l: N(2), r: { t: 'fn', f: 'sqrt', x: x } } };
          case 'cbrt': return { t: 'div', l: dx, r: { t: 'mul', l: N(3), r: { t: 'pow', l: { t: 'fn', f: 'cbrt', x: x }, r: N(2) } } };
          case 'abs': return { t: 'mul', l: { t: 'div', l: x, r: { t: 'fn', f: 'abs', x: x } }, r: dx };
          default: throw new Error('cannot differentiate ' + nd.f);
        }
      }
      default: throw new Error('cannot differentiate node type ' + nd.t);
    }
  }

  function simplify(nd) {
    // one bottom-up pass; caller repeats to fixpoint
    function s(n) {
      switch (n.t) {
        case 'add': case 'sub': case 'mul': case 'div': case 'pow':
          n.l = s(n.l); n.r = s(n.r); break;
        case 'neg': n.x = s(n.x); break;
        case 'fn': n.x = s(n.x); break;
      }
      return rule(n);
    }
    function rule(n) {
      var l = n.l, r = n.r;
      switch (n.t) {
        case 'add':
          if (isNum(l, 0)) return r;
          if (isNum(r, 0)) return l;
          if (isNum(l) && isNum(r)) return N(l.v + r.v);
          if (same(l, r)) return { t: 'mul', l: N(2), r: l };
          return n;
        case 'sub':
          if (isNum(r, 0)) return l;
          if (isNum(l, 0)) return { t: 'neg', x: r };
          if (isNum(l) && isNum(r)) return N(l.v - r.v);
          if (same(l, r)) return N(0);
          return n;
        case 'mul':
          if (isNum(l, 0) || isNum(r, 0)) return N(0);
          if (isNum(l, 1)) return r;
          if (isNum(r, 1)) return l;
          if (isNum(l) && isNum(r)) return N(l.v * r.v);
          if (isNum(l, -1)) return { t: 'neg', x: r };
          if (isNum(r, -1)) return { t: 'neg', x: l };
          return n;
        case 'div':
          if (isNum(l, 0)) return N(0);
          if (isNum(r, 1)) return l;
          if (isNum(l) && isNum(r)) return N(l.v / r.v);
          if (same(l, r)) return N(1);
          return n;
        case 'pow':
          if (isNum(r, 0)) return N(1);
          if (isNum(r, 1)) return l;
          if (isNum(l, 0)) return N(0);
          if (isNum(l, 1)) return N(1);
          if (isNum(l) && isNum(r)) return N(Math.pow(l.v, r.v));
          return n;
        case 'neg':
          if (isNum(n.x)) return N(-n.x.v);
          if (n.x.t === 'neg') return n.x.x;
          return n;
        default: return n;
      }
    }
    return s(nd);
  }

  var PREC = { add: 1, sub: 1, mul: 2, div: 2, pow: 3, neg: 4, fn: 4, n: 4, x: 4 };
  function nodePrec(n) { return PREC[n.t] || 4; }

  function str(n, parentPrec) {
    parentPrec = parentPrec || 0;
    var s;
    switch (n.t) {
      case 'n':
        s = String(parseFloat(n.v.toPrecision(12)));
        break;
      case 'x': s = 'x'; break;
      case 'add': s = str(n.l, 1) + ' + ' + str(n.r, 1); break;
      case 'sub': s = str(n.l, 1) + ' - ' + str(n.r, 2); break;
      case 'mul': s = str(n.l, 2) + '*' + str(n.r, 2); break;
      case 'div': s = str(n.l, 2) + '/' + str(n.r, 3); break;
      case 'pow': s = str(n.l, 3) + '^' + str(n.r, 4); break;
      case 'neg': s = '-' + str(n.x, 3); break;
      case 'fn': s = n.f + '(' + str(n.x, 0) + ')'; break;
      default: throw new Error('stringify: ' + n.t);
    }
    return nodePrec(n) < parentPrec ? '(' + s + ')' : s;
  }


  // ---------- Symbolic integration (pattern-based) ----------
  // Returns antiderivative AST. Throws 'cannot integrate' when no rule matches.
  // Coverage: polynomials, 1/x, trig/exp/log with linear arguments, a few
  // by-parts patterns. Verified by differentiating the result (see test).
  function linearParts(nd) {
    // returns {a,b} if nd == a*x + b, else null
    function coeff(n) {
      if (n.t === 'x') return { a: 1, b: 0 };
      if (n.t === 'n') return { a: 0, b: n.v };
      if (n.t === 'neg' && n.x.t === 'x') return { a: -1, b: 0 };
      if (n.t === 'mul' && isNum(n.l) && n.r.t === 'x') return { a: n.l.v, b: 0 };
      if (n.t === 'mul' && isNum(n.r) && n.l.t === 'x') return { a: n.r.v, b: 0 };
      if (n.t === 'add' || n.t === 'sub') {
        var L = coeff(n.l), R = coeff(n.r);
        if (!L || !R) return null;
        return n.t === 'add' ? { a: L.a + R.a, b: L.b + R.b } : { a: L.a - R.a, b: L.b - R.b };
      }
      return null;
    }
    var c = coeff(nd);
    return c && c.a !== 0 ? c : null;
  }

  function integrate(nd, ST) {
    nd = simplify(nd);
    function rec(n) { return integrate(n, ST); }
    function say(rule) { if (ST) ST.push({ rule: rule, expr: str(nd, 0) }); }
    // constants and x
    if (nd.t === 'n') { say('Constant rule'); return { t: 'mul', l: nd, r: V() }; }
    if (nd.t === 'x') { say('Power rule on x'); return { t: 'div', l: { t: 'pow', l: V(), r: N(2) }, r: N(2) }; }
    if (nd.t === 'add') { say('Sum rule'); return { t: 'add', l: rec(nd.l), r: rec(nd.r) }; }
    if (nd.t === 'sub') { say('Difference rule'); return { t: 'sub', l: rec(nd.l), r: rec(nd.r) }; }
    if (nd.t === 'neg') { say('Constant multiple'); return { t: 'neg', x: rec(nd.x) }; }
    if (nd.t === 'mul' && isNum(nd.l)) { say('Constant multiple'); return { t: 'mul', l: nd.l, r: rec(nd.r) }; }
    if (nd.t === 'mul' && isNum(nd.r)) { say('Constant multiple'); return { t: 'mul', l: nd.r, r: rec(nd.l) }; }
    // x^n
    if (nd.t === 'pow' && nd.l.t === 'x' && isNum(nd.r)) {
      if (Math.abs(nd.r.v + 1) < 1e-12) { say('Log rule: 1/x integrates to ln|x|'); return { t: 'fn', f: 'ln', x: V() }; }
      say('Power rule for integrals'); return { t: 'div', l: { t: 'pow', l: V(), r: N(nd.r.v + 1) }, r: N(nd.r.v + 1) };
    }
    // (ax+b)^n
    if (nd.t === 'pow' && isNum(nd.r)) {
      var lp = linearParts(nd.l);
      if (lp && Math.abs(nd.r.v + 1) > 1e-12) {
        say('Linear substitution');
        return { t: 'div', l: { t: 'pow', l: nd.l, r: N(nd.r.v + 1) }, r: N(lp.a * (nd.r.v + 1)) }; }
    }
    // by-parts patterns: x*sin(x), x*cos(x), x*exp(x)
    if (nd.t === 'mul' && ((nd.l.t === 'x' && nd.r.t === 'fn') || (nd.r.t === 'x' && nd.l.t === 'fn'))) {
      var fn = nd.l.t === 'fn' ? nd.l : nd.r, fx = fn.x;
      if (fx.t === 'x') {
        if (fn.f === 'sin') { say('Integration by parts'); return { t: 'add', l: { t: 'neg', x: { t: 'mul', l: V(), r: { t: 'fn', f: 'cos', x: V() } } }, r: { t: 'fn', f: 'sin', x: V() } }; }
        if (fn.f === 'cos') { say('Integration by parts'); return { t: 'add', l: { t: 'mul', l: V(), r: { t: 'fn', f: 'sin', x: V() } }, r: { t: 'fn', f: 'cos', x: V() } }; }
        if (fn.f === 'exp') { say('Integration by parts'); return { t: 'mul', l: { t: 'sub', l: V(), r: N(1) }, r: { t: 'fn', f: 'exp', x: V() } }; }
      }
    }
    // f(g(x)) with linear g: trig / exp / 1/x
    if (nd.t === 'fn') {
      var x = nd.x, ab = linearParts(x);
      if (ab) {
        var a = ab.a;
        switch (nd.f) {
          case 'sin': say('Standard form: sin(ax+b)'); return { t: 'div', l: { t: 'neg', x: { t: 'fn', f: 'cos', x: x } }, r: N(a) };
          case 'cos': say('Standard form: cos(ax+b)'); return { t: 'div', l: { t: 'fn', f: 'sin', x: x }, r: N(a) };
          case 'tan': say('Standard form: tan(ax+b)'); return { t: 'div', l: { t: 'neg', x: { t: 'fn', f: 'ln', x: { t: 'fn', f: 'cos', x: x } } }, r: N(a) };
          case 'exp': say('Standard form: exp(ax+b)'); return { t: 'div', l: { t: 'fn', f: 'exp', x: x }, r: N(a) };
        }
      }
      if (nd.f === 'ln' && x.t === 'x') {
        say('By parts on ln(x)');
        return { t: 'sub', l: { t: 'mul', l: V(), r: { t: 'fn', f: 'ln', x: V() } }, r: V() }; }
    }
    // c/x and c/x^n
    if (nd.t === 'div' && isNum(nd.l)) {
      if (nd.r.t === 'x') return { t: 'mul', l: nd.l, r: { t: 'fn', f: 'ln', x: V() } };
      if (nd.r.t === 'pow' && nd.r.l.t === 'x' && isNum(nd.r.r) && Math.abs(nd.r.r.v - 1) > 1e-12) {
        var nn = 1 - nd.r.r.v;
        return { t: 'div', l: { t: 'mul', l: nd.l, r: { t: 'pow', l: V(), r: N(nn) } }, r: N(nn) };
      }
    }
    // a^x
    if (nd.t === 'pow' && isNum(nd.l) && nd.r.t === 'x') {
      say('Exponential form a^x');
      return { t: 'div', l: nd, r: { t: 'fn', f: 'ln', x: nd.l } }; }
    // 1/(1+x^2) -> atan ; 1/sqrt(1-x^2) -> asin
    if (nd.t === 'div' && isNum(nd.l, 1)) {
      var d = simplify(nd.r);
      if (d.t === 'add' && isNum(d.l, 1) && d.r.t === 'pow' && d.r.l.t === 'x' && isNum(d.r.r, 2))
        return { t: 'fn', f: 'atan', x: V() };
      if (d.t === 'fn' && d.f === 'sqrt') {
        var sx = simplify(d.x);
        if (sx.t === 'sub' && isNum(sx.l, 1) && sx.r.t === 'pow' && sx.r.l.t === 'x' && isNum(sx.r.r, 2))
          return { t: 'fn', f: 'asin', x: V() };
      }
    }
    throw new Error('cannot integrate this form (try numeric ∫ instead)');
  }

  function integrateSteps(src) {
    if (!src || !src.trim()) throw new Error('empty expression');
    var ast = parse(tokenize(src));
    var steps = [];
    var f = integrate(ast, steps);
    for (var i = 0; i < 12; i++) {
      var before = JSON.stringify(f);
      f = simplify(f);
      if (JSON.stringify(f) === before) break;
    }
    steps.push({ rule: 'Simplify', expr: str(f, 0) });
    return { steps: steps, result: str(f, 0) };
  }

  function integrateStr(src) {
    if (!src || !src.trim()) throw new Error('empty expression');
    var ast = parse(tokenize(src));
    var f = integrate(ast, null);
    for (var i = 0; i < 12; i++) {
      var before = JSON.stringify(f);
      f = simplify(f);
      if (JSON.stringify(f) === before) break;
    }
    return str(f, 0);
  }


  // expandStr(src): expand products/powers into sum of monomials (textbook FOIL etc.)
  function expandStr(src) {
    if (!src || !src.trim()) throw new Error('empty expression');
    var ast = parse(tokenize(src));
    function isAdd(n) { return n.t === 'add' || n.t === 'sub'; }
    function expand(n) {
      switch (n.t) {
        case 'n': case 'x': return n;
        case 'neg': return { t: 'neg', x: expand(n.x) };
        case 'fn': return { t: 'fn', f: n.f, x: expand(n.x) };
        case 'add': return { t: 'add', l: expand(n.l), r: expand(n.r) };
        case 'sub': return { t: 'sub', l: expand(n.l), r: expand(n.r) };
        case 'mul': {
          var l = expand(n.l), r = expand(n.r);
          // distribute: (a+b)*c, a*(b+c), (a+b)*(c+d)
          function terms(x) { return x.t === 'add' ? terms(x.l).concat(terms(x.r)) : (x.t === 'sub' ? terms(x.l).concat([{ t: 'neg', x: x.r }]) : [x]); }
          var lt = terms(l), rt = terms(r);
          if (lt.length === 1 && rt.length === 1) return { t: 'mul', l: lt[0], r: rt[0] };
          var acc = null;
          lt.forEach(function (a) {
            rt.forEach(function (b) {
              var p = { t: 'mul', l: a, r: b };
              acc = acc ? { t: 'add', l: acc, r: p } : p;
            });
          });
          return acc;
        }
        case 'div': return { t: 'div', l: expand(n.l), r: expand(n.r) };
        case 'pow': {
          var b = expand(n.l);
          if (n.r.t === 'n' && Number.isInteger(n.r.v) && n.r.v >= 2 && n.r.v <= 4 && isAdd(b)) {
            var res = b;
            for (var i = 1; i < n.r.v; i++) res = expand({ t: 'mul', l: res, r: b });
            return res;
          }
          return { t: 'pow', l: b, r: n.r };
        }
        default: return n;
      }
    }
    var e = expand(ast);
    for (var i = 0; i < 12; i++) {
      var before = JSON.stringify(e);
      e = simplify(e);
      if (JSON.stringify(e) === before) break;
    }
    return str(e, 0);
  }

  function differentiateSteps(src) {
    if (!src || !src.trim()) throw new Error('empty expression');
    var ast = parse(tokenize(src));
    var steps = [];
    var d = diff(ast, steps);
    for (var i = 0; i < 12; i++) {
      var before = JSON.stringify(d);
      d = simplify(d);
      if (JSON.stringify(d) === before) break;
    }
    steps.push({ rule: 'Simplify', expr: str(d, 0) });
    return { steps: steps, result: str(d, 0) };
  }

  function differentiate(src) {
    if (!src || !src.trim()) throw new Error('empty expression');
    var ast = parse(tokenize(src));
    var d = diff(ast, null);
    for (var i = 0; i < 12; i++) {
      var before = JSON.stringify(d);
      d = simplify(d);
      if (JSON.stringify(d) === before) break;
    }
    return { ast: d, text: str(d, 0) };
  }


  // Taylor coefficients of src about x=a up to order n.
  // evalFn(exprStr, x) evaluates an expression string at x (injected to avoid a hard CalcEngine dependency).
  function taylor(src, a, order, evalFn) {
    if (!src || !src.trim()) throw new Error('empty expression');
    order = Math.round(Number(order));
    if (!(order >= 0 && order <= 12)) throw new Error('order must be 0..12');
    a = Number(a);
    if (!isFinite(a)) throw new Error('bad center');
    var coeffs = [], current = src, fact = 1;
    for (var k = 0; k <= order; k++) {
      if (k > 0) { current = differentiate(current).text; fact *= k; }
      var v = evalFn(current, a);
      if (!isFinite(v)) throw new Error('derivative not finite at center (order ' + k + ')');
      coeffs.push(v / fact);
    }
    return coeffs;
  }
  function taylorStr(coeffs, a) {
    function f(x) { return String(parseFloat(Number(x).toPrecision(10))); }
    var parts = [];
    for (var k = 0; k < coeffs.length; k++) {
      var c = coeffs[k];
      if (Math.abs(c) < 1e-12) continue;
      var term = f(Math.abs(c));
      if (k === 1) term += '*(x' + (a >= 0 ? '-' + f(a) : '+' + f(-a)) + ')';
      else if (k > 1) term += '*(x' + (a >= 0 ? '-' + f(a) : '+' + f(-a)) + ')^' + k;
      parts.push((c < 0 ? '- ' : (parts.length ? '+ ' : '')) + term);
    }
    return parts.length ? parts.join(' ') : '0';
  }

  return { differentiate: differentiate, differentiateSteps: differentiateSteps, integrateStr: integrateStr, integrateSteps: integrateSteps, expandStr: expandStr, taylor: taylor, taylorStr: taylorStr, _parse: function (s) { return parse(tokenize(s)); }, _str: str };
})();

/* tools-engine.js — pure math for Programmer, Units, Matrix, Stats, Solver.
 * No DOM. Node-testable (module.exports) and browser-inlineable.
 */
var ToolsEngine = (function () {

  /* ================= Programmer (BigInt, two's complement) ================= */
  function mask(bits) { return (1n << BigInt(bits)) - 1n; }

  function parseProg(str, base) {
    str = String(str).trim().replace(/_/g, '');
    if (!str) return 0n;
    var neg = false;
    if (str[0] === '-') { neg = true; str = str.slice(1); }
    else if (str[0] === '+') { str = str.slice(1); }
    var digits = '0123456789abcdef', v = 0n, b = BigInt(base);
    str = str.toLowerCase();
    if (!str.length) throw new Error('empty input');
    for (var i = 0; i < str.length; i++) {
      var d = digits.indexOf(str[i]);
      if (d < 0 || d >= base) throw new Error('invalid digit "' + str[i] + '" for base ' + base);
      v = v * b + BigInt(d);
    }
    return neg ? -v : v;
  }

  // unsigned (wrapped) representation in given base
  function fmtProg(v, base, bits) {
    v = BigInt(v) & mask(bits);
    return v.toString(base).toUpperCase();
  }
  // signed (two's complement) interpretation
  function signed(v, bits) {
    v = BigInt(v) & mask(bits);
    var half = 1n << BigInt(bits - 1);
    return v >= half ? v - (1n << BigInt(bits)) : v;
  }
  function progOp(op, a, b, bits) {
    a = BigInt(a) & mask(bits); b = BigInt(b) & mask(bits);
    var m = mask(bits);
    switch (op) {
      case 'AND': return (a & b) & m;
      case 'OR': return (a | b) & m;
      case 'XOR': return (a ^ b) & m;
      case 'NOT': return (~a) & m;
      case '<<': return (a << b) & m;
      case '>>': return (signed(a, bits) >> b) & m; // arithmetic shift on signed value
      default: throw new Error('unknown op: ' + op);
    }
  }

  /* ================= Units ================= */
  var UNITS = {
    Length: { m: 1, km: 1000, cm: 0.01, mm: 0.001, mi: 1609.344, yd: 0.9144, ft: 0.3048, 'in': 0.0254, nmi: 1852, au: 149597870700, ly: 9460730472580800 },
    Mass: { kg: 1, g: 0.001, mg: 0.000001, lb: 0.45359237, oz: 0.028349523125, t: 1000, st: 6.35029318 },
    Time: { s: 1, ms: 0.001, min: 60, h: 3600, d: 86400, wk: 604800, yr: 31557600 },
    Data: { B: 1, KB: 1024, MB: 1048576, GB: 1073741824, TB: 1099511627776, b: 0.125, Kb: 128, Mb: 131072 },
    Angle: { deg: 1, rad: 57.29577951308232, grad: 0.9, turn: 360 },
    Speed: { 'm/s': 1, 'km/h': 0.2777777777777778, mph: 0.44704, 'ft/s': 0.3048, knot: 0.5144444444444445 },
    Area: { 'm²': 1, 'km²': 1000000, 'cm²': 0.0001, 'ft²': 0.09290304, 'in²': 0.00064516, acre: 4046.8564224, ha: 10000 },
    Volume: { L: 1, mL: 0.001, 'm³': 1000, gal: 3.785411784, qt: 0.946352946, pt: 0.473176473, 'fl oz': 0.0295735295625, cup: 0.24 },
    Pressure: { Pa: 1, kPa: 1000, bar: 100000, psi: 6894.757293168, atm: 101325, mmHg: 133.322387415 },
    Energy: { J: 1, kJ: 1000, cal: 4.184, kcal: 4184, Wh: 3600, kWh: 3600000, eV: 1.602176634e-19, BTU: 1055.05585262 }
  };
  var TEMP = {
    toC: { C: function (x) { return x; }, F: function (x) { return (x - 32) * 5 / 9; }, K: function (x) { return x - 273.15; }, R: function (x) { return (x - 491.67) * 5 / 9; } },
    fromC: { C: function (x) { return x; }, F: function (x) { return x * 9 / 5 + 32; }, K: function (x) { return x + 273.15; }, R: function (x) { return x * 9 / 5 + 491.67; } }
  };
  function convertUnits(v, from, to, cat) {
    v = Number(v);
    if (!isFinite(v)) throw new Error('bad value');
    if (cat === 'Temperature') {
      if (!(from in TEMP.toC) || !(to in TEMP.fromC)) throw new Error('unknown temperature unit');
      return TEMP.fromC[to](TEMP.toC[from](v));
    }
    var t = UNITS[cat];
    if (!t || !(from in t) || !(to in t)) throw new Error('unknown unit');
    return v * t[from] / t[to];
  }
  function unitCategories() { return Object.keys(UNITS).concat(['Temperature']); }
  function unitsIn(cat) { return cat === 'Temperature' ? ['C', 'F', 'K', 'R'] : Object.keys(UNITS[cat] || {}); }

  /* ================= Matrix ================= */
  function checkSame(A, B) {
    if (A.length !== B.length || A[0].length !== B[0].length) throw new Error('dimension mismatch');
  }
  function checkSquare(M) {
    if (!M.length || M.length !== M[0].length) throw new Error('needs square matrix');
  }
  function mAdd(A, B) {
    checkSame(A, B);
    return A.map(function (r, i) { return r.map(function (x, j) { return x + B[i][j]; }); });
  }
  function mSub(A, B) {
    checkSame(A, B);
    return A.map(function (r, i) { return r.map(function (x, j) { return x - B[i][j]; }); });
  }
  function mMul(A, B) {
    if (A[0].length !== B.length) throw new Error('dimension mismatch for multiply');
    var n = A.length, m = B[0].length, k = B.length, C = [];
    for (var i = 0; i < n; i++) {
      C[i] = [];
      for (var j = 0; j < m; j++) {
        var s = 0;
        for (var t = 0; t < k; t++) s += A[i][t] * B[t][j];
        C[i][j] = s;
      }
    }
    return C;
  }
  function mTranspose(M) {
    return M[0].map(function (_, j) { return M.map(function (r) { return r[j]; }); });
  }
  function mDet(M) {
    checkSquare(M);
    var n = M.length, A = M.map(function (r) { return r.slice(); }), d = 1;
    for (var c = 0; c < n; c++) {
      var piv = c;
      for (var r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
      if (Math.abs(A[piv][c]) < 1e-12) return 0;
      if (piv !== c) { var tmp = A[c]; A[c] = A[piv]; A[piv] = tmp; d = -d; }
      d *= A[c][c];
      for (var r2 = c + 1; r2 < n; r2++) {
        var f = A[r2][c] / A[c][c];
        for (var k = c; k < n; k++) A[r2][k] -= f * A[c][k];
      }
    }
    return d;
  }
  function mInv(M) {
    checkSquare(M);
    var n = M.length;
    var A = M.map(function (r, i) {
      return r.concat(Array.apply(null, { length: n }).map(function (_, j) { return i === j ? 1 : 0; }));
    });
    for (var c = 0; c < n; c++) {
      var piv = c;
      for (var r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
      if (Math.abs(A[piv][c]) < 1e-12) throw new Error('singular matrix (no inverse)');
      var tmp = A[c]; A[c] = A[piv]; A[piv] = tmp;
      var div = A[c][c];
      for (var k = 0; k < 2 * n; k++) A[c][k] /= div;
      for (var r2 = 0; r2 < n; r2++) {
        if (r2 === c) continue;
        var f = A[r2][c];
        for (var k2 = 0; k2 < 2 * n; k2++) A[r2][k2] -= f * A[c][k2];
      }
    }
    return A.map(function (r) { return r.slice(n); });
  }

  /* ================= Statistics ================= */
  function parseList(s) {
    var xs = String(s).split(/[,;\s\n]+/).filter(function (x) { return x.length; }).map(Number);
    if (!xs.length) throw new Error('enter numbers separated by commas or spaces');
    if (xs.some(isNaN)) throw new Error('could not parse all values as numbers');
    return xs;
  }
  function sSum(xs) { return xs.reduce(function (a, b) { return a + b; }, 0); }
  function sMean(xs) { return sSum(xs) / xs.length; }
  function sMin(xs) { return Math.min.apply(null, xs); }
  function sMax(xs) { return Math.max.apply(null, xs); }
  function sMedian(xs) {
    var s = xs.slice().sort(function (a, b) { return a - b; }), n = s.length, m = Math.floor(n / 2);
    return n % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  function sMode(xs) {
    var freq = {}, best = 0;
    xs.forEach(function (x) { freq[x] = (freq[x] || 0) + 1; if (freq[x] > best) best = freq[x]; });
    var modes = Object.keys(freq).filter(function (k) { return freq[k] === best; }).map(Number);
    return (best === 1 && modes.length === xs.length) ? [] : modes;
  }
  function sVarP(xs) { var m = sMean(xs); return sMean(xs.map(function (x) { return (x - m) * (x - m); })); }
  function sVarS(xs) {
    if (xs.length < 2) throw new Error('need at least 2 values for sample variance');
    var m = sMean(xs);
    return xs.reduce(function (a, x) { return a + (x - m) * (x - m); }, 0) / (xs.length - 1);
  }

  /* ================= Solvers ================= */
  function solveQuad(a, b, c) {
    a = Number(a); b = Number(b); c = Number(c);
    if (!isFinite(a + b + c)) throw new Error('bad coefficients');
    if (a === 0) throw new Error('not quadratic (a = 0)');
    var d = b * b - 4 * a * c, out = { disc: d, roots: [], complex: null };
    if (d > 0) { var s = Math.sqrt(d); out.roots = [(-b + s) / (2 * a), (-b - s) / (2 * a)]; }
    else if (d === 0) { out.roots = [-b / (2 * a)]; }
    else { var im = Math.sqrt(-d) / (2 * a), re = -b / (2 * a); out.complex = re + ' ± ' + Math.abs(im) + 'i'; }
    return out;
  }
  function solveLin2(a1, b1, c1, a2, b2, c2) {
    var d = a1 * b2 - a2 * b1;
    if (Math.abs(d) < 1e-12) throw new Error('no unique solution (parallel or coincident)');
    return { x: (c1 * b2 - c2 * b1) / d, y: (a1 * c2 - a2 * c1) / d };
  }


  /* ================= Numerical methods (f: JS function of one variable) ================= */
  function numDeriv(f, x) {
    if (!isFinite(x)) throw new Error('bad point');
    var h = 6e-6 * Math.max(1, Math.abs(x));
    var fp = f(x + h), fm = f(x - h);
    if (!isFinite(fp) || !isFinite(fm)) throw new Error('function not finite near x');
    return (fp - fm) / (2 * h);
  }
  function numInteg(f, a, b) {
    a = Number(a); b = Number(b);
    if (!isFinite(a + b)) throw new Error('bad bounds');
    if (a === b) return 0;
    var flip = false;
    if (a > b) { var t = a; a = b; b = t; flip = true; }
    function simp(fa, fm, fb, h) { return h / 6 * (fa + 4 * fm + fb); }
    function rec(fa, fm, fb, a, b, whole, tol, depth) {
      var m = (a + b) / 2, lm = (a + m) / 2, rm = (m + b) / 2;
      var flm = f(lm), frm = f(rm);
      if (!isFinite(flm) || !isFinite(frm)) throw new Error('function not finite in interval');
      var left = simp(fa, flm, fm, m - a), right = simp(fm, frm, fb, b - m);
      var delta = left + right - whole;
      if (depth <= 0 || Math.abs(delta) < 15 * tol) return left + right + delta / 15;
      return rec(fa, flm, fm, a, m, left, tol / 2, depth - 1) +
             rec(fm, frm, fb, m, b, right, tol / 2, depth - 1);
    }
    var fa = f(a), fb = f(b), m0 = (a + b) / 2, fm = f(m0);
    if (!isFinite(fa) || !isFinite(fb) || !isFinite(fm)) throw new Error('function not finite at bounds');
    var r = rec(fa, fm, fb, a, b, simp(fa, fm, fb, b - a), 1e-10, 20);
    return flip ? -r : r;
  }
  function findRoot(f, a, b) {
    a = Number(a); b = Number(b);
    var fa = f(a), fb = f(b);
    if (!isFinite(fa) || !isFinite(fb)) throw new Error('function not finite at bracket ends');
    if (fa === 0) return a;
    if (fb === 0) return b;
    if (fa * fb > 0) throw new Error('no sign change: f(a) and f(b) have the same sign');
    for (var i = 0; i < 200; i++) {
      var m = (a + b) / 2, fm = f(m);
      if (!isFinite(fm)) throw new Error('function not finite inside bracket');
      if (fm === 0 || (b - a) / 2 < 1e-13) return m;
      if (fa * fm < 0) { b = m; fb = fm; } else { a = m; fa = fm; }
    }
    return (a + b) / 2;
  }
  function sigmaSum(f, n1, n2) {
    n1 = Math.round(Number(n1)); n2 = Math.round(Number(n2));
    if (!isFinite(n1 + n2)) throw new Error('bad bounds');
    if (n2 < n1) throw new Error('upper bound < lower bound');
    if (n2 - n1 > 1e7) throw new Error('range too large');
    var s = 0;
    for (var n = n1; n <= n2; n++) {
      var v = f(n);
      if (!isFinite(v)) throw new Error('non-finite term at n=' + n);
      s += v;
    }
    return s;
  }

  /* ================= Number theory ================= */
  function modPow(b, e, m) {
    b = BigInt(b); e = BigInt(e); m = BigInt(m);
    var r = 1n;
    while (e > 0n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m; e >>= 1n; }
    return r;
  }
  function isPrime(n) {
    n = Number(n);
    if (!isFinite(n) || Math.abs(n - Math.round(n)) > 1e-9) throw new Error('needs an integer');
    n = Math.round(n);
    if (n < 2) return false;
    var small = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37], i;
    for (i = 0; i < small.length; i++) { if (n === small[i]) return true; if (n % small[i] === 0) return false; }
    var d = n - 1, s = 0;
    while (d % 2 === 0) { d /= 2; s++; }
    var bn = BigInt(n), bd = BigInt(d), bases = [2, 7, 61];
    for (i = 0; i < bases.length; i++) {
      var a = bases[i] % n;
      if (a === 0) continue;
      var x = modPow(a, bd, bn);
      if (x === 1n || x === bn - 1n) continue;
      var cont = false;
      for (var r = 1; r < s; r++) { x = (x * x) % bn; if (x === bn - 1n) { cont = true; break; } }
      if (!cont) return false;
    }
    return true;
  }
  function primeFactors(n) {
    n = Number(n);
    if (!isFinite(n) || Math.abs(n - Math.round(n)) > 1e-9) throw new Error('needs an integer');
    n = Math.round(n);
    if (n < 2) throw new Error('needs integer >= 2');
    if (n > 1e12) throw new Error('too large (limit 1e12)');
    var f = [], d = 2;
    while (d * d <= n) { while (n % d === 0) { f.push(d); n /= d; } d += (d === 2 ? 1 : 2); }
    if (n > 1) f.push(n);
    return f;
  }

  /* ================= Regression & fractions ================= */
  function linReg(pairs) {
    var n = pairs.length;
    if (n < 2) throw new Error('need at least 2 points');
    var sx = 0, sy = 0, sxx = 0, sxy = 0, i;
    for (i = 0; i < n; i++) {
      var px = Number(pairs[i][0]), py = Number(pairs[i][1]);
      if (!isFinite(px + py)) throw new Error('bad point');
      sx += px; sy += py; sxx += px * px; sxy += px * py;
    }
    var denom = n * sxx - sx * sx;
    if (Math.abs(denom) < 1e-12) throw new Error('undefined slope (vertical line)');
    var m = (n * sxy - sx * sy) / denom, b = (sy - m * sx) / n;
    var ym = sy / n, ssTot = 0, ssRes = 0;
    for (i = 0; i < n; i++) {
      var d = pairs[i][1] - ym; ssTot += d * d;
      var r = pairs[i][1] - (m * pairs[i][0] + b); ssRes += r * r;
    }
    return { m: m, b: b, r2: ssTot === 0 ? 1 : 1 - ssRes / ssTot };
  }
  function toFraction(x, maxDen) {
    maxDen = maxDen || 1000000;
    x = Number(x);
    if (!isFinite(x)) throw new Error('not finite');
    var neg = x < 0; x = Math.abs(x);
    var h1 = 1, h2 = 0, k1 = 0, k2 = 1, b = x, bh = Math.round(x), bk = 1;
    for (var it = 0; it < 64; it++) {
      var a = Math.floor(b);
      var h = a * h1 + h2, k = a * k1 + k2;
      if (k > maxDen || !isFinite(b)) break;
      bh = h; bk = k;
      if (Math.abs(x - h / k) < 1e-12) break;
      h2 = h1; h1 = h; k2 = k1; k1 = k;
      b = 1 / (b - a);
    }
    return (neg ? '-' : '') + bh + '/' + bk;
  }
  function solveLin3(m11, m12, m13, c1, m21, m22, m23, c2, m31, m32, m33, c3) {
    var M = [[m11, m12, m13], [m21, m22, m23], [m31, m32, m33]];
    var inv = mInv(M);
    var C = [Number(c1), Number(c2), Number(c3)];
    return {
      x: inv[0][0] * C[0] + inv[0][1] * C[1] + inv[0][2] * C[2],
      y: inv[1][0] * C[0] + inv[1][1] * C[1] + inv[1][2] * C[2],
      z: inv[2][0] * C[0] + inv[2][1] * C[1] + inv[2][2] * C[2]
    };
  }


  /* ================= Complex numbers {re, im} ================= */
  function C(re, im) { return { re: Number(re), im: Number(im) }; }
  function cAdd(a, b) { return C(a.re + b.re, a.im + b.im); }
  function cSub(a, b) { return C(a.re - b.re, a.im - b.im); }
  function cMul(a, b) { return C(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re); }
  function cDiv(a, b) {
    var d = b.re * b.re + b.im * b.im;
    if (d === 0) throw new Error('complex division by zero');
    return C((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d);
  }
  function cMag(a) { return Math.hypot(a.re, a.im); }
  function cArg(a) { return Math.atan2(a.im, a.re); }
  function cConj(a) { return C(a.re, -a.im); }
  function cPow(a, n) {
    n = Math.round(Number(n));
    if (!isFinite(n)) throw new Error('bad exponent');
    if (n === 0) return C(1, 0);
    var neg = n < 0; n = Math.abs(n);
    var r = C(1, 0), base = a;
    while (n > 0) { if (n % 2 === 1) r = cMul(r, base); base = cMul(base, base); n = Math.floor(n / 2); }
    return neg ? cDiv(C(1, 0), r) : r;
  }
  function cParse(s) {
    s = String(s).replace(/\s+/g, '');
    if (!s) throw new Error('empty complex input');
    // forms: a+bi, a-bi, a, bi, -bi, i, -i
    var m = s.match(/^([+-]?[^+-i]+)?([+-].*)?$/);
    var re = 0, im = 0;
    function num(x) { var v = parseFloat(x); if (isNaN(v)) throw new Error('bad complex: ' + s); return v; }
    if (/i$/.test(s)) {
      var body = s.slice(0, -1);
      var k = Math.max(body.lastIndexOf('+'), body.lastIndexOf('-'));
      if (k > 0) { re = num(body.slice(0, k)); var ims = body.slice(k); im = (ims === '+' || ims === '') ? 1 : (ims === '-' ? -1 : num(ims)); }
      else if (k === 0) { im = (body === '+' || body === '') ? 1 : (body === '-' ? -1 : num(body)); }
      else { im = body === '' ? 1 : num(body); }
    } else { re = num(s); }
    if (!isFinite(re + im)) throw new Error('bad complex: ' + s);
    return C(re, im);
  }
  function cStr(c, prec) {
    prec = prec === undefined ? 10 : prec;
    function f(x) { return String(parseFloat(x.toPrecision(prec))); }
    if (Math.abs(c.im) < 1e-12) return f(c.re);
    if (Math.abs(c.re) < 1e-12) return f(c.im) + 'i';
    return f(c.re) + (c.im >= 0 ? '+' : '') + f(c.im) + 'i';
  }

  /* ================= Financial (TVM, end-of-period, yearly) ================= */
  function tvmSolve(k) {
    // Fundamental equation (end-of-period): PV + PMT*(g-1)/(i*g) + FV/g = 0, g=(1+i)^n
    // Sign convention: cash outflows negative, inflows positive.
    var keys = ['n', 'iy', 'pv', 'pmt', 'fv'];
    var missing = keys.filter(function (x) { return k[x] === null || k[x] === undefined || k[x] === ''; });
    if (missing.length !== 1) throw new Error('leave exactly one field empty');
    var m = missing[0];
    var n = +k.n, iy = +k.iy, pv = +k.pv, pmt = +k.pmt, fv = +k.fv;
    if (keys.some(function (x) { return x !== m && !isFinite(+k[x]); })) throw new Error('bad input');
    if (m !== 'n' && !(n > 0)) throw new Error('n must be positive');
    var i = iy / 100;
    function fvn(ii, nn) { // FV from rate ii and periods nn
      var gg = Math.pow(1 + ii, nn);
      if (Math.abs(ii) < 1e-12) return -pv - pmt * nn;
      return -pv * gg - pmt * (gg - 1) / ii;
    }
    if (m === 'fv') return fvn(i, n);
    if (m === 'pv') {
      var g = Math.pow(1 + i, n);
      if (Math.abs(i) < 1e-12) return -fv - pmt * n;
      return -fv / g - pmt * (g - 1) / (i * g);
    }
    if (m === 'pmt') {
      var g2 = Math.pow(1 + i, n);
      if (Math.abs(i) < 1e-12) return -(pv + fv) / n;
      return -(pv * g2 + fv) * i / (g2 - 1);
    }
    if (m === 'n') {
      var target = fv;
      function f(nn) { return fvn(i, nn) - target; }
      if (Math.abs(f(0)) < 1e-9) return 0;
      var lo = 0, hi = 1;
      while (f(lo) * f(hi) > 0 && hi < 1e6) hi *= 2;
      if (hi >= 1e6) throw new Error('no solution found');
      for (var it = 0; it < 200; it++) {
        var mid = (lo + hi) / 2, fm = f(mid);
        if (Math.abs(fm) < 1e-9) return mid;
        if (f(lo) * fm <= 0) hi = mid; else lo = mid;
      }
      return (lo + hi) / 2;
    }
    if (m === 'iy') {
      var r = 0.05;
      for (var k2 = 0; k2 < 100; k2++) {
        var h = 1e-7;
        var fr = fvn(r, n) - fv;
        if (Math.abs(fr) < 1e-9) return r * 100;
        var dr = (fvn(r + h, n) - fvn(r - h, n)) / (2 * h);
        if (!isFinite(dr) || Math.abs(dr) < 1e-12) throw new Error('no solution found');
        var nr = r - fr / dr;
        if (!isFinite(nr)) throw new Error('no solution found');
        if (Math.abs(nr - r) < 1e-12) return nr * 100;
        r = nr;
      }
      throw new Error('no solution found');
    }
  }

  /* ================= Distributions ================= */
  function erf(x) {
    if (x === 0) return 0;
    var s = x < 0 ? -1 : 1; x = Math.abs(x);
    var t = 1 / (1 + 0.3275911 * x);
    var y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return s * y;
  }
  function normalPDF(x, mu, sd) {
    mu = mu || 0; sd = sd === undefined ? 1 : sd;
    if (sd <= 0) throw new Error('sd must be positive');
    var z = (x - mu) / sd;
    return Math.exp(-z * z / 2) / (sd * Math.sqrt(2 * Math.PI));
  }
  function normalCDF(x, mu, sd) {
    mu = mu || 0; sd = sd === undefined ? 1 : sd;
    if (sd <= 0) throw new Error('sd must be positive');
    return 0.5 * (1 + erf((x - mu) / (sd * Math.SQRT2)));
  }
  function binomCoeff(n, k) {
    if (k < 0 || k > n) return 0;
    k = Math.min(k, n - k);
    var r = 1;
    for (var i = 1; i <= k; i++) r = r * (n - k + i) / i;
    return Math.round(r);
  }
  function binomPMF(n, k, p) {
    if (p < 0 || p > 1) throw new Error('p must be in [0,1]');
    return binomCoeff(n, k) * Math.pow(p, k) * Math.pow(1 - p, n - k);
  }
  function binomCDF(n, k, p) {
    var s = 0;
    for (var j = 0; j <= k; j++) s += binomPMF(n, j, p);
    return s;
  }
  function poissonPMF(lam, k) {
    if (lam <= 0) throw new Error('lambda must be positive');
    if (k < 0 || Math.abs(k - Math.round(k)) > 1e-9) throw new Error('k must be non-negative integer');
    k = Math.round(k);
    var r = Math.exp(-lam);
    for (var j = 1; j <= k; j++) r *= lam / j;
    return r;
  }

  /* ================= Vectors (3D arrays) ================= */
  function vDot(a, b) {
    if (a.length !== b.length) throw new Error('dimension mismatch');
    return a.reduce(function (s, x, i) { return s + x * b[i]; }, 0);
  }
  function vCross(a, b) {
    if (a.length !== 3 || b.length !== 3) throw new Error('cross product needs 3D vectors');
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }
  function vMag(a) { return Math.sqrt(vDot(a, a)); }
  function vAngle(a, b) {
    var m = vMag(a) * vMag(b);
    if (m === 0) throw new Error('zero vector');
    var c = Math.max(-1, Math.min(1, vDot(a, b) / m));
    return Math.acos(c); // radians
  }

  /* ================= Modular arithmetic ================= */
  function modInv(a, m) {
    a = Math.round(a); m = Math.round(m);
    if (m <= 0) throw new Error('modulus must be positive');
    a = ((a % m) + m) % m;
    var t = 0, nt = 1, r = m, nr = a;
    while (nr !== 0) {
      var q = Math.floor(r / nr);
      var tmp = nt; nt = t - q * nt; t = tmp;
      tmp = nr; nr = r - q * nr; r = tmp;
    }
    if (r !== 1) throw new Error('no inverse (not coprime)');
    return ((t % m) + m) % m;
  }
  function totient(n) {
    n = Math.round(Number(n));
    if (!isFinite(n) || n < 1) throw new Error('needs positive integer');
    var r = n, p = 2, nn = n;
    while (p * p <= nn) {
      if (nn % p === 0) { while (nn % p === 0) nn /= p; r -= r / p; }
      p += (p === 2 ? 1 : 2);
    }
    if (nn > 1) r -= r / nn;
    return Math.round(r);
  }

  /* ================= Dates (proleptic Gregorian) ================= */
  function jdn(y, m, d) {
    y = Math.round(y); m = Math.round(m); d = Math.round(d);
    if (m < 1 || m > 12 || d < 1 || d > 31) throw new Error('bad date');
    var a = Math.floor((14 - m) / 12);
    y += 4800 - a; m += 12 * a - 3;
    return d + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
  }
  function fromJdn(j) {
    var a = j + 32044, b = Math.floor((4 * a + 3) / 146097), c = a - Math.floor(146097 * b / 4);
    var d = Math.floor((4 * c + 3) / 1461), e = c - Math.floor(1461 * d / 4), m = Math.floor((5 * e + 2) / 153);
    return { d: e - Math.floor((153 * m + 2) / 5) + 1, m: m + 3 - 12 * Math.floor(m / 10), y: 100 * b + d - 4800 + Math.floor(m / 10) };
  }
  function daysBetween(d1, d2) { return jdn(d2.y, d2.m, d2.d) - jdn(d1.y, d1.m, d1.d); }
  function addDays(dt, n) { return fromJdn(jdn(dt.y, dt.m, dt.d) + Math.round(n)); }

  /* ================= Triangle solver ================= */
  var D2R = Math.PI / 180;
  function triSSS(a, b, c) {
    [a, b, c].forEach(function (x) { if (!(x > 0)) throw new Error('sides must be positive'); });
    if (a + b <= c || a + c <= b || b + c <= a) throw new Error('triangle inequality violated');
    function ang(op, s1, s2) { return Math.acos(Math.max(-1, Math.min(1, (s1 * s1 + s2 * s2 - op * op) / (2 * s1 * s2)))) / D2R; }
    var A = ang(a, b, c), B = ang(b, a, c), Cc = 180 - A - B;
    var s = (a + b + c) / 2;
    return { A: A, B: B, C: Cc, area: Math.sqrt(s * (s - a) * (s - b) * (s - c)) };
  }
  function triSAS(a, Cdeg, b) {
    if (!(a > 0 && b > 0)) throw new Error('sides must be positive');
    if (!(Cdeg > 0 && Cdeg < 180)) throw new Error('angle must be in (0,180)');
    var C = Cdeg * D2R;
    var c = Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(C));
    return triSSS(a, b, c);
  }
  function triASA(Adeg, c, Bdeg) {
    if (!(Adeg > 0 && Bdeg > 0 && Adeg + Bdeg < 180)) throw new Error('angles must be positive and sum < 180');
    if (!(c > 0)) throw new Error('side must be positive');
    var A = Adeg * D2R, B = Bdeg * D2R, Cc = Math.PI - A - B;
    var a = c * Math.sin(A) / Math.sin(Cc), b = c * Math.sin(B) / Math.sin(Cc);
    var r = triSSS(a, b, c);
    r.A = Adeg; r.B = Bdeg; r.C = 180 - Adeg - Bdeg;
    return r;
  }

  /* ================= Numeric limit ================= */
  function numLimit(f, a) {
    function side(dir) {
      var prev = f(a + dir * 0.1), vals = [prev];
      for (var k = 2; k <= 8; k++) {
        var h = dir * Math.pow(10, -k);
        var v = f(a + h);
        if (!isFinite(v)) throw new Error('not finite near a');
        vals.push(v); prev = v;
      }
      return prev;
    }
    var L = side(-1), R = side(1);
    if (Math.abs(L - R) > 1e-6 * Math.max(1, Math.abs(L), Math.abs(R))) throw new Error('left and right limits disagree');
    return (L + R) / 2;
  }



  /* ================= Complex elementary functions ================= */
  function cExp(z) { var e = Math.exp(z.re); return C(e * Math.cos(z.im), e * Math.sin(z.im)); }
  function cSin(z) { return C(Math.sin(z.re) * Math.cosh(z.im), Math.cos(z.re) * Math.sinh(z.im)); }
  function cCos(z) { return C(Math.cos(z.re) * Math.cosh(z.im), -Math.sin(z.re) * Math.sinh(z.im)); }
  function cTan(z) { return cDiv(cSin(z), cCos(z)); }
  function cLog(z) { return C(Math.log(cMag(z)), cArg(z)); }
  function cSqrt(z) {
    var r = Math.sqrt(cMag(z)), th = cArg(z) / 2;
    return C(r * Math.cos(th), r * Math.sin(th));
  }
  function cAbs(z) { return C(cMag(z), 0); }
  function cPowC(a, b) {
    // a^b = exp(b * log(a)), principal branch
    if (a.re === 0 && a.im === 0) {
      if (b.re === 0 && b.im === 0) throw new Error('0^0 undefined');
      return C(0, 0);
    }
    return cExp(cMul(b, cLog(a)));
  }

  /* ================= Complex expression evaluator ================= */
  // cEvaluate(src, z): parse & eval with complex arithmetic. Variable: z. Consts: pi, e, i.
  function cEvaluate(src, z) {
    var s = String(src), pos = 0;
    function err(m) { throw new Error('complex: ' + m); }
    function peek() { return s[pos]; }
    function skip() { while (pos < s.length && /\s/.test(s[pos])) pos++; }
    function num() {
      skip();
      var m = s.slice(pos).match(/^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/);
      if (!m) err('expected number at ' + pos);
      pos += m[0].length;
      return C(parseFloat(m[0]), 0);
    }
    function ident() {
      skip();
      var m = s.slice(pos).match(/^[a-zA-Z]+/);
      if (!m) err('expected identifier at ' + pos);
      pos += m[0].length;
      return m[0].toLowerCase();
    }
    function expr() {
      var v = term();
      for (;;) { skip(); var c = peek();
        if (c === '+') { pos++; v = cAdd(v, term()); }
        else if (c === '-') { pos++; v = cSub(v, term()); }
        else break;
      }
      return v;
    }
    function term() {
      var v = factor();
      for (;;) { skip(); var c = peek();
        if (c === '*') { pos++; v = cMul(v, factor()); }
        else if (c === '/') { pos++; v = cDiv(v, factor()); }
        else break;
      }
      return v;
    }
    function factor() {
      var v = unary();
      skip();
      if (peek() === '^') { pos++; var e2 = factor(); v = cPowC(v, e2); }
      return v;
    }
    function unary() {
      skip();
      if (peek() === '-') { pos++; var v = unary(); return C(-v.re, -v.im); }
      if (peek() === '+') { pos++; return unary(); }
      return prim();
    }
    function prim() {
      skip();
      var c = peek();
      if (c === '(') { pos++; var v = expr(); skip(); if (peek() !== ')') err('expected )'); pos++; return v; }
      if (/[0-9.]/.test(c)) return num();
      if (/[a-zA-Z]/.test(c)) {
        var id = ident();
        if (id === 'z') return z;
        if (id === 'i') return C(0, 1);
        if (id === 'pi') return C(Math.PI, 0);
        if (id === 'e') return C(Math.E, 0);
        skip();
        if (peek() !== '(') err('expected ( after ' + id);
        pos++;
        var a = expr();
        skip(); if (peek() !== ')') err('expected )'); pos++;
        switch (id) {
          case 'exp': return cExp(a);
          case 'sin': return cSin(a);
          case 'cos': return cCos(a);
          case 'tan': return cTan(a);
          case 'log': case 'ln': return cLog(a);
          case 'sqrt': return cSqrt(a);
          case 'abs': return cAbs(a);
          case 'conj': return C(a.re, -a.im);
          case 're': return C(a.re, 0);
          case 'im': return C(a.im, 0);
          default: err('unknown function ' + id);
        }
      }
      err('unexpected ' + c);
    }
    var v = expr();
    skip();
    if (pos < s.length) err('trailing input');
    return v;
  }


  /* ================= Unit-aware arithmetic ================= */
  // Dimensions: L=length, M=mass, T=time, Th=temperature
  var UA_UNITS = {
    // length (to meters)
    m: [1, [1,0,0,0]], km: [1000, [1,0,0,0]], cm: [0.01, [1,0,0,0]], mm: [0.001, [1,0,0,0]],
    ft: [0.3048, [1,0,0,0]], inch: [0.0254, [1,0,0,0]], 'in': [0.0254, [1,0,0,0]],
    mi: [1609.344, [1,0,0,0]], mile: [1609.344, [1,0,0,0]], yd: [0.9144, [1,0,0,0]],
    // mass (to kg)
    kg: [1, [0,1,0,0]], g: [0.001, [0,1,0,0]], lb: [0.45359237, [0,1,0,0]], oz: [0.028349523125, [0,1,0,0]],
    // time (to seconds)
    s: [1, [0,0,1,0]], sec: [1, [0,0,1,0]], min: [60, [0,0,1,0]], hr: [3600, [0,0,1,0]], hour: [3600, [0,0,1,0]], day: [86400, [0,0,1,0]],
    // derived
    N: [1, [1,1,-2,0]], J: [1, [2,1,-2,0]], W: [1, [2,1,-3,0]], Pa: [1, [-1,1,-2,0]], Hz: [1, [0,0,-1,0]],
    // volume (to m^3)
    L: [0.001, [3,0,0,0]], mL: [1e-6, [3,0,0,0]], gal: [0.00378541, [3,0,0,0]]
  };
  function sameDim(a, b) { return a.every(function (d, i) { return d === b[i]; }); }
  function parseUnitExpr(src) {
    // returns {value (SI), dim, unitStr} — parses "5m", "3 ft", "9.8m/s^2", "2kg"
    var s = String(src).trim();
    var m = s.match(/^([+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)\s*([a-zA-Z/\^0-9]*)$/);
    if (!m) throw new Error('bad quantity: ' + s);
    var val = parseFloat(m[1]), ustr = m[4] || '';
    if (!ustr) return { value: val, dim: [0,0,0,0], unit: '' };
    // split by / : numerator and denominator
    var parts = ustr.split('/');
    var factor = 1, dim = [0,0,0,0];
    parts.forEach(function (p, pi) {
      // each part may be like "m", "s^2", "m^2"
      var pm = p.match(/^([a-zA-Z]+)(\^(\d+))?$/);
      if (!pm) throw new Error('bad unit: ' + p);
      var u = UA_UNITS[pm[1]];
      if (!u) throw new Error('unknown unit: ' + pm[1]);
      var pw = parseInt(pm[3] || '1', 10) * (pi === 0 ? 1 : -1);
      factor *= Math.pow(u[0], pw);
      for (var i = 0; i < 4; i++) dim[i] += u[1][i] * pw;
    });
    return { value: val * factor, dim: dim, unit: ustr };
  }
  function unitCalc(src) {
    // tokenize: quantities and operators
    var s = String(src).trim();
    if (!s) throw new Error('empty');
    // split keeping operators, but careful: "m/s" contains / inside unit
    // strategy: match quantities greedily
    var toks = [], i = 0;
    while (i < s.length) {
      if (/\s/.test(s[i])) { i++; continue; }
      if ('+-*/()^'.indexOf(s[i]) >= 0 && !(s[i] === '-' && (toks.length === 0 || toks[toks.length-1] === '(' || '+-*/^'.indexOf(toks[toks.length-1]) >= 0))) {
        // check: is this / part of a unit like m/s? Only if previous token was a quantity with unit
        toks.push(s[i]); i++; continue;
      }
      // quantity: number + optional unit
      var m = s.slice(i).match(/^([+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)\s*([a-zA-Z]+(\^\d+)?(\/[a-zA-Z]+(\^\d+)?)*)/);
      if (!m) {
        var m2 = s.slice(i).match(/^([+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)/);
        if (!m2) throw new Error('parse error at: ' + sliceSafe(s, i, i + 10));
        toks.push({ q: parseUnitExpr(m2[0]) }); i += m2[0].length; continue;
      }
      toks.push({ q: parseUnitExpr(m[0]) }); i += m[0].length;
    }
    // shunting-yard to RPN
    var out = [], ops = [], prec = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 3 };
    toks.forEach(function (t) {
      if (t.q) out.push(t);
      else if (t === '(') ops.push(t);
      else if (t === ')') { while (ops.length && ops[ops.length-1] !== '(') out.push(ops.pop()); ops.pop(); }
      else { while (ops.length && ops[ops.length-1] !== '(' && prec[ops[ops.length-1]] >= prec[t]) out.push(ops.pop()); ops.push(t); }
    });
    while (ops.length) out.push(ops.pop());
    // evaluate RPN
    var st = [];
    out.forEach(function (t) {
      if (t.q) { st.push(t.q); return; }
      var b = st.pop(), a = st.pop();
      if (!a || !b) throw new Error('bad expression');
      var r;
      if (t === '+' || t === '-') {
        if (!sameDim(a.dim, b.dim)) throw new Error('dimension mismatch: cannot ' + (t === '+' ? 'add' : 'subtract'));
        r = { value: t === '+' ? a.value + b.value : a.value - b.value, dim: a.dim.slice(), unit: a.unit };
      } else if (t === '*') {
        r = { value: a.value * b.value, dim: a.dim.map(function (d, i) { return d + b.dim[i]; }), unit: (a.unit && b.unit) ? a.unit + '*' + b.unit : (a.unit || b.unit) };
      } else if (t === '/') {
        if (b.value === 0) throw new Error('division by zero');
        r = { value: a.value / b.value, dim: a.dim.map(function (d, i) { return d - b.dim[i]; }), unit: (a.unit && b.unit) ? a.unit + '/' + b.unit : (a.unit || ('1/' + b.unit)) };
      } else if (t === '^') {
        if (b.dim.some(function (d) { return d !== 0; })) throw new Error('exponent must be dimensionless');
        var e2 = Math.round(b.value);
        r = { value: Math.pow(a.value, b.value), dim: a.dim.map(function (d) { return d * e2; }), unit: a.unit ? a.unit + '^' + e2 : '' };
      }
      st.push(r);
    });
    if (st.length !== 1) throw new Error('bad expression');
    return st[0];
  }
  function fmtUnit(r) {
    // format SI value back to a readable unit
    var v = r.value, dim = r.dim;
    function dimEq(d) { return sameDim(dim, d); }
    var unit = r.unit, out = v;
    if (dimEq([1,0,0,0])) { // length: pick sensible
      if (Math.abs(v) >= 1000) { out = v / 1000; unit = 'km'; }
      else if (Math.abs(v) >= 1) { out = v; unit = 'm'; }
      else if (Math.abs(v) >= 0.01) { out = v * 100; unit = 'cm'; }
      else { out = v * 1000; unit = 'mm'; }
    } else if (dimEq([0,1,0,0])) {
      if (Math.abs(v) >= 1) { out = v; unit = 'kg'; } else { out = v * 1000; unit = 'g'; }
    } else if (dimEq([0,0,1,0])) {
      if (Math.abs(v) >= 3600) { out = v / 3600; unit = 'hr'; }
      else if (Math.abs(v) >= 60) { out = v / 60; unit = 'min'; }
      else { out = v; unit = 's'; }
    } else if (dimEq([1,1,-2,0])) { out = v; unit = 'N'; }
    else if (dimEq([2,1,-2,0])) { out = v; unit = 'J'; }
    else if (dimEq([2,1,-3,0])) { out = v; unit = 'W'; }
    else if (dimEq([0,0,-1,0])) { out = v; unit = 'Hz'; }
    else if (dimEq([1,0,-1,0])) { // speed
      if (Math.abs(v) >= 10) { out = v * 3.6; unit = 'km/h'; } else { out = v; unit = 'm/s'; }
    } else if (dimEq([1,0,-2,0])) { out = v; unit = 'm/s^2'; }
    else if (dimEq([3,0,0,0])) {
      if (Math.abs(v) >= 1) { out = v; unit = 'm^3'; } else { out = v * 1000; unit = 'L'; }
    }
    var sv = Math.abs(out) >= 1e-4 && Math.abs(out) < 1e10 ? String(parseFloat(out.toPrecision(8))) : out.toExponential(4);
    return sv + (unit ? ' ' + unit : '');
  }


  /* ================= Polynomial roots (Durand-Kerner) ================= */
  // coeffs: highest degree first, e.g. [1,0,-1] = x^2-1. Returns array of C.
  function polyRoots(coeffs) {
    var n = coeffs.length - 1;
    if (n < 1) throw new Error('need at least degree 1');
    if (n > 20) throw new Error('degree too high (max 20)');
    // normalize leading coeff to 1
    var a = coeffs.map(function (c) { return c / coeffs[0]; });
    function peval(co, z) {
      var r = C(0, 0);
      for (var i = 0; i < co.length; i++) r = cAdd(cMul(r, z), C(co[i], 0));
      return r;
    }
    // initial guesses: powers of 0.4+0.9i
    var roots = [], base = C(0.4, 0.9), p = C(1, 0);
    for (var i = 0; i < n; i++) { p = cMul(p, base); roots.push(C(p.re, p.im)); }
    for (var it = 0; it < 200; it++) {
      var maxd = 0;
      for (var j = 0; j < n; j++) {
        var num = peval(a, roots[j]), den = C(1, 0);
        for (var k = 0; k < n; k++) if (k !== j) den = cMul(den, cSub(roots[j], roots[k]));
        if (cMag(den) < 1e-300) den = C(1e-300, 0);
        var delta = cDiv(num, den);
        roots[j] = cSub(roots[j], delta);
        var d = cMag(delta); if (d > maxd) maxd = d;
      }
      if (maxd < 1e-12) break;
    }
    // polish: sort by real then imag
    roots.sort(function (x, y) { return (x.re - y.re) || (x.im - y.im); });
    return roots;
  }

  /* ================= Nonlinear system solver (Newton 2x2) ================= */
  // fns: [f(x,y), g(x,y)] as JS functions. Returns {x, y, iters}.
  function newtonSystem(fns, x0, y0) {
    var x = x0, y = y0, h = 1e-7;
    for (var it = 0; it < 100; it++) {
      var f = fns[0](x, y), g = fns[1](x, y);
      if (Math.hypot(f, g) < 1e-12) return { x: x, y: y, iters: it, converged: true };
      // numerical Jacobian
      var fx = (fns[0](x + h, y) - f) / h, fy = (fns[0](x, y + h) - f) / h;
      var gx = (fns[1](x + h, y) - g) / h, gy = (fns[1](x, y + h) - g) / h;
      var det = fx * gy - fy * gx;
      if (Math.abs(det) < 1e-300) throw new Error('singular Jacobian');
      var dx = (-f * gy + fy * g) / det, dy = (-fx * g + f * gx) / det;
      x += dx; y += dy;
      if (!isFinite(x) || !isFinite(y)) throw new Error('diverged');
    }
    return { x: x, y: y, iters: 100, converged: Math.hypot(fns[0](x, y), fns[1](x, y)) < 1e-9 };
  }

  /* ================= Double integral (numeric) ================= */
  // f(x,y), rectangle [x0,x1]x[y0,y1], adaptive Simpson in 2D via nested calls
  function doubleInteg(f, x0, x1, y0, y1) {
    function inner(y) {
      // integrate f(x,y) over x via Simpson with n=200
      var n = 200, h = (x1 - x0) / n, s = f(x0, y) + f(x1, y);
      for (var i = 1; i < n; i++) s += f(x0 + i * h, y) * (i % 2 ? 4 : 2);
      return s * h / 3;
    }
    var n = 200, h = (y1 - y0) / n, s = inner(y0) + inner(y1);
    for (var j = 1; j < n; j++) s += inner(y0 + j * h) * (j % 2 ? 4 : 2);
    return s * h / 3;
  }


  /* ================= Symbolic Laplace transforms ================= */
  // laplaceStr(src): L{f(t)} using pattern rules on variable t. Returns string.
  // NOTE: implemented via DiffEngine-style AST in app layer; here the rule table.
  var LAPLACE_RULES = [
    [/^1$/, '1/s'], [/^t$/, '1/s^2'],
    [/^t\^2$/, '2/s^3'], [/^t\^3$/, '6/s^4'], [/^t\^4$/, '24/s^5'],
    [/^exp\((-?\d*\.?\d*)\*t\)$/, '1/(s-$1)'], [/^exp\(t\)$/, '1/(s-1)'],
    [/^sin\(t\)$/, '1/(s^2+1)'], [/^cos\(t\)$/, 's/(s^2+1)'],
    [/^sin\((-?\d*\.?\d*)\*t\)$/, '$1/(s^2+$1^2)'], [/^cos\((-?\d*\.?\d*)\*t\)$/, 's/(s^2+$1^2)'],
    [/^sinh\(t\)$/, '1/(s^2-1)'], [/^cosh\(t\)$/, 's/(s^2-1)']
  ];
  function laplaceTerm(term) {
    var t = term.replace(/\s+/g, '');
    for (var i = 0; i < LAPLACE_RULES.length; i++) {
      var m = t.match(LAPLACE_RULES[i][0]);
      if (m) {
        var r = LAPLACE_RULES[i][1];
        for (var k = 1; k < m.length; k++) r = r.split('$' + k).join(m[k] === '' ? '1' : m[k]);
        return r;
      }
    }
    return null;
  }
  function laplaceStr(src) {
    // split top-level sum, handle constant multiples
    var s = String(src).replace(/\s+/g, '');
    if (!s) throw new Error('empty');
    var terms = [], depth = 0, cur = '';
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (c === '(') depth++;
      if (c === ')') depth--;
      if ((c === '+' || c === '-') && depth === 0 && cur !== '') { terms.push(cur); cur = c === '+' ? '' : '-'; }
      else cur += c;
    }
    if (cur) terms.push(cur);
    var out = terms.map(function (t) {
      var neg = t[0] === '-'; if (neg) t = t.slice(1);
      var cm = t.match(/^([0-9.]+)\*(.+)$/);
      var coef = '', body = t;
      if (cm) { coef = cm[1]; body = cm[2]; }
      var L = laplaceTerm(body);
      if (!L) throw new Error('no rule for: ' + body + ' (try 1, t, t^n, exp(at), sin(at), cos(at), sinh, cosh)');
      var res = coef ? (coef === '1' ? L : coef + '*(' + L + ')') : L;
      return (neg ? '-' : '') + res;
    });
    return out.join(' + ').replace(/\+ -/g, '- ');
  }

  /* ================= Inequality solver ================= */
  // solve linear/quadratic inequalities: returns interval string
  // form: {a, b, c} for ax^2+bx+c, op in <,<=,>,>=
  function solveIneq(a, b, c, op) {
    function fmt(x) { return String(parseFloat(x.toPrecision(8))); }
    function iv(lo, hi, loC, hiC) {
      var l = lo === -Infinity ? '(-∞' : ((loC ? '[' : '(') + fmt(lo));
      var r = hi === Infinity ? '∞)' : (fmt(hi) + (hiC ? ']' : ')'));
      return l + ', ' + r;
    }
    var le = op[0] === '<';
    var eq = op.length === 2; // <= or >=
    if (Math.abs(a) < 1e-15) { // linear: bx + c
      if (Math.abs(b) < 1e-15) {
        var t = c < 0;
        var holds = le ? t : !t;
        return holds ? '(-∞, ∞)' : '∅ (no solution)';
      }
      var r0 = -c / b;
      var flip = b < 0;
      var isLe = flip ? !le : le;
      if (isLe) return iv(-Infinity, r0, false, eq);
      return iv(r0, Infinity, eq, false);
    }
    var disc = b * b - 4 * a * c;
    if (disc < -1e-12) {
      // no real roots: sign = sign(a)
      var holds2 = le ? (a < 0) : (a > 0);
      return holds2 ? '(-∞, ∞)' : '∅ (no solution)';
    }
    var r1, r2;
    if (Math.abs(disc) < 1e-12) { r1 = r2 = -b / (2 * a); }
    else { var s = Math.sqrt(disc); r1 = (-b - s) / (2 * a); r2 = (-b + s) / (2 * a); if (r1 > r2) { var t2 = r1; r1 = r2; r2 = t2; } }
    var up = a > 0; // parabola opens up
    // want <0 (le) or >0
    if (Math.abs(r1 - r2) < 1e-12) {
      if (eq && ((le && up) || (!le && !up))) return '{' + fmt(r1) + '}';
      var h = (le && !up) || (!le && up);
      return h ? '(-∞, ∞) \\ {' + fmt(r1) + '}' : '∅ (no solution)';
    }
    if (le === up) return iv(r1, r2, eq, eq); // between roots
    return iv(-Infinity, r1, false, eq) + ' ∪ ' + iv(r2, Infinity, eq, false);
  }

  /* ================= DFT ================= */
  function dft(xs) {
    var N = xs.length;
    if (N === 0) throw new Error('empty');
    if (N > 4096) throw new Error('too many points (max 4096)');
    var out = [];
    for (var k = 0; k < N; k++) {
      var re = 0, im = 0;
      for (var n = 0; n < N; n++) {
        var ang = -2 * Math.PI * k * n / N;
        re += xs[n] * Math.cos(ang); im += xs[n] * Math.sin(ang);
      }
      out.push({ re: re, im: im, mag: Math.hypot(re, im), phase: Math.atan2(im, re) });
    }
    return out;
  }

  /* ================= Continued fractions ================= */
  function contFrac(x, maxTerms) {
    maxTerms = maxTerms || 20;
    var terms = [], v = x;
    for (var i = 0; i < maxTerms; i++) {
      var a = Math.floor(v + 1e-12);
      terms.push(a);
      var f = v - a;
      if (f < 1e-12) break;
      v = 1 / f;
      if (!isFinite(v)) break;
    }
    // convergents
    var conv = [], pn2 = 0, pn1 = 1, qn2 = 1, qn1 = 0;
    terms.forEach(function (a) {
      var pn = a * pn1 + pn2, qn = a * qn1 + qn2;
      conv.push(pn / qn);
      pn2 = pn1; pn1 = pn; qn2 = qn1; qn1 = qn;
    });
    return { terms: terms, convergents: conv };
  }

  /* ================= Prime tools ================= */
  function nthPrime(n) {
    n = Math.round(n);
    if (n < 1 || n > 1000000) throw new Error('n must be 1..1000000');
    if (n <= 6) return [2, 3, 5, 7, 11, 13][n - 1];
    // upper bound: n(ln n + ln ln n)
    var ub = Math.ceil(n * (Math.log(n) + Math.log(Math.log(n)))) + 10;
    var sieve = new Uint8Array(ub + 1), count = 0;
    for (var i = 2; i <= ub; i++) {
      if (!sieve[i]) {
        count++;
        if (count === n) return i;
        if (i * i <= ub) for (var j = i * i; j <= ub; j += i) sieve[j] = 1;
      }
    }
    throw new Error('bound too low');
  }
  function primePi(x) {
    x = Math.floor(x);
    if (x < 2) return 0;
    if (x > 1e8) throw new Error('x too large (max 1e8)');
    var sieve = new Uint8Array(x + 1), count = 0;
    for (var i = 2; i <= x; i++) {
      if (!sieve[i]) {
        count++;
        if (i * i <= x) for (var j = i * i; j <= x; j += i) sieve[j] = 1;
      }
    }
    return count;
  }


  /* ================= Natural language queries ================= */
  // nlAsk(q): pattern-based NL math. Returns {answer, plot?} or throws.
  // Uses global CalcEngine / DiffEngine (set in browser; injected in tests).
  var NUMWORDS = { zero:0, one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9,
    ten:10, eleven:11, twelve:12, thirteen:13, fourteen:14, fifteen:15, sixteen:16, seventeen:17,
    eighteen:18, nineteen:19, twenty:20, thirty:30, forty:40, fifty:50, sixty:60, seventy:70,
    eighty:80, ninety:90, hundred:100, thousand:1000, million:1000000 };
  function wordsToNumbers(s) {
    // phrase-level: "twenty one" -> 21, "one hundred five" -> 105
    var toks = s.split(/(\s+|(?=[+\-*\/^()])|(?<=[+\-*\/^()]))/);
    var out = [], i = 0;
    function parseNumRun(start) {
      var total = 0, cur = 0, j = start;
      while (j < toks.length) {
        var t = toks[j];
        if (/^\s*$/.test(t)) {
          // whitespace: peek ahead — continue run only if next word is a numword
          var k = j + 1;
          while (k < toks.length && /^\s*$/.test(toks[k])) k++;
          if (k >= toks.length) break;
          var nw = toks[k].toLowerCase().replace(/-/g, ' ').trim().split(/\s+/)[0];
          if (!(nw in NUMWORDS)) break;
          j = k; // consume whitespace and continue
          continue;
        }
        var w = t.toLowerCase().replace(/-/g, ' ').trim();
        var parts = w.split(/\s+/), okAll = true;
        parts.forEach(function (p) { if (!(p in NUMWORDS)) okAll = false; });
        if (!okAll || !w) break;
        parts.forEach(function (p) {
          var v = NUMWORDS[p];
          if (v === 100) cur = (cur || 1) * 100;
          else if (v >= 1000) { cur = (cur || 1) * v; total += cur; cur = 0; }
          else cur += v;
        });
        j++;
      }
      return { val: total + cur, next: j };
    }
    while (i < toks.length) {
      var t = toks[i];
      var w0 = t.toLowerCase().trim();
      if (w0 && (w0 in NUMWORDS)) {
        var r = parseNumRun(i);
        out.push(String(r.val));
        i = r.next;
      } else {
        out.push(t);
        i++;
      }
    }
    return out.join('')
      .replace(/\bplus\b/gi, '+').replace(/\bminus\b/gi, '-')
      .replace(/\btimes\b/gi, '*').replace(/\bdivided by\b/gi, '/')
      .replace(/\bmultiplied by\b/gi, '*');
  }
  function nlAsk(q) {
    var CE = (typeof CalcEngine !== 'undefined') ? CalcEngine : null;
    var DE = (typeof DiffEngine !== 'undefined') ? DiffEngine : null;
    var TE = ToolsEngine;
    if (!CE) throw new Error('CalcEngine unavailable');
    var s = String(q).trim();
    if (!s) throw new Error('empty query');
    s = wordsToNumbers(s);
    // strip leading question framing early so downstream patterns see clean expr
    s = s.replace(/^(?:what is|calculate|compute|evaluate|how much is)\s+/i, '').replace(/\?$/, '');
    var low = s.toLowerCase();
    function ev(expr, vars) { return CE.evaluate(expr, vars); }
    function fmt(v) { return CE.formatResult(v); }

    var m;
    // integrate X from A to B (numeric definite)
    if ((m = low.match(/^(?:integrate|integral of|compute the integral of)\s+(.+?)\s+from\s+(.+?)\s+to\s+(.+)$/))) {
      var fstr = m[1], a = ev(m[2]), b = ev(m[3]);
      CE.setAngleMode('rad');
      try { var r = TE.numInteg(function (x) { return ev(fstr, { x: x }); }, a, b); }
      finally { }
      return { answer: '∫[' + a + ',' + b + '] ' + fstr + ' dx = ' + fmt(r) };
    }
    // integrate X (symbolic indefinite)
    if ((m = low.match(/^(?:integrate|integral of|antiderivative of)\s+(.+)$/))) {
      if (!DE) throw new Error('symbolic engine unavailable');
      return { answer: '∫' + m[1] + ' dx = ' + DE.integrateStr(m[1]) + ' + C' };
    }
    // derivative of X
    if ((m = low.match(/^(?:derivative of|differentiate|d\/dx of|derive)\s+(.+)$/))) {
      if (!DE) throw new Error('symbolic engine unavailable');
      return { answer: 'd/dx[' + m[1] + '] = ' + DE.differentiate(m[1]).text };
    }
    // solve X = Y (try numeric root on X-Y)
    if ((m = low.match(/^(?:solve|find x (?:for|where))\s+(.+?)\s*=\s*(.+)$/))) {
      var lhs = m[1], rhs = m[2];
      CE.setAngleMode('rad');
      var f = function (x) { return ev('(' + lhs + ')-(' + rhs + ')', { x: x }); };
      // try bisection over several brackets
      for (var b0 = -10; b0 < 10; b0 += 2) {
        try {
          var r2 = TE.findRoot(f, b0, b0 + 2);
          if (isFinite(r2)) return { answer: 'x = ' + fmt(r2) + '  (verify: LHS−RHS = ' + fmt(f(r2)) + ')' };
        } catch (e) { }
      }
      throw new Error('no root found in [-10,10] (try a narrower question)');
    }
    // factor N
    if ((m = low.match(/^(?:factor|factorize|prime factors of|prime factorization of)\s+(-?\d+)$/))) {
      var n = parseInt(m[1], 10);
      var fac = TE.primeFactors(Math.abs(n));
      return { answer: n + ' = ' + fac.join(' × ') };
    }
    // is N prime
    if ((m = low.match(/^(?:is\s+)?(-?\d+)\s+(?:prime|a prime number)\??$/))) {
      var p = parseInt(m[1], 10);
      return { answer: p + (TE.isPrime(p) ? ' is prime ✓' : ' is not prime') };
    }
    // gcd / lcm
    if ((m = low.match(/^(?:gcd|greatest common divisor)(?: of)?\s+(-?\d+)\s+(?:and\s+)?(-?\d+)$/))) {
      var g = ev('gcd(' + m[1] + ',' + m[2] + ')');
      return { answer: 'gcd(' + m[1] + ',' + m[2] + ') = ' + fmt(g) };
    }
    if ((m = low.match(/^(?:lcm|least common multiple)(?: of)?\s+(-?\d+)\s+(?:and\s+)?(-?\d+)$/))) {
      return { answer: 'lcm(' + m[1] + ',' + m[2] + ') = ' + fmt(ev('lcm(' + m[1] + ',' + m[2] + ')')) };
    }
    // plot X
    if ((m = low.match(/^(?:plot|graph)\s+(.+)$/))) {
      return { answer: 'plotting ' + m[1], plot: m[1] };
    }
    // convert X unit to unit
    if ((m = low.match(/^(?:convert\s+)?([0-9.]+)\s*([a-zA-Z/\^]+)\s+(?:to|in)\s+([a-zA-Z/\^]+)$/))) {
      var r3 = TE.unitCalc(m[1] + m[2]);
      // convert: express in target
      return { answer: m[1] + ' ' + m[2] + ' = ' + TE.fmtUnit({ value: r3.value, dim: r3.dim, unit: m[3] }) };
    }
    // X percent of Y
    if ((m = low.match(/^([0-9.]+)\s*(?:%|percent)\s+of\s+(.+)$/))) {
      return { answer: m[1] + '% of ' + m[2] + ' = ' + fmt(ev(m[1] + '/100*(' + m[2] + ')')) };
    }
    // average/mean of list
    if ((m = low.match(/^(?:average|mean) of\s+(.+)$/))) {
      var nums = m[1].split(/[,\s]+/).map(parseFloat).filter(isFinite);
      if (!nums.length) throw new Error('no numbers found');
      var avg = nums.reduce(function (s, x) { return s + x; }, 0) / nums.length;
      return { answer: 'mean = ' + fmt(avg) + '  (n=' + nums.length + ')' };
    }
    // standard deviation
    if ((m = low.match(/^(?:standard deviation|std dev|stddev) of\s+(.+)$/))) {
      var ns2 = m[1].split(/[,\s]+/).map(parseFloat).filter(isFinite);
      if (ns2.length < 2) throw new Error('need ≥2 numbers');
      var me = ns2.reduce(function (s, x) { return s + x; }, 0) / ns2.length;
      var va = ns2.reduce(function (s, x) { return s + (x - me) * (x - me); }, 0) / (ns2.length - 1);
      return { answer: 'σ = ' + fmt(Math.sqrt(va)) + '  (sample, n=' + ns2.length + ')' };
    }
    // expand
    if ((m = low.match(/^expand\s+(.+)$/))) {
      if (!DE || !DE.expandStr) throw new Error('expand unavailable');
      return { answer: m[1] + ' = ' + DE.expandStr(m[1]) };
    }
    // laplace of
    if ((m = low.match(/^(?:laplace|l\{)(?: of)?\s*(.+?)\}?$/))) {
      var lf = m[1].replace(/^of\b\s*/i, '');
      return { answer: 'L{' + lf + '} = ' + TE.laplaceStr(lf) };
    }
    // limit
    if ((m = low.match(/^(?:limit of\s+)?(.+?)\s+as\s+x\s+(?:approaches|->|→)\s*(.+)$/))) {
      var lv = TE.numLimit(function (x) { return ev(m[1], { x: x }); }, ev(m[2]));
      return { answer: 'lim(x→' + m[2] + ') ' + m[1] + ' = ' + fmt(lv) };
    }
    // sum from A to B of EXPR
    if ((m = low.match(/^(?:sum\s+)?from\s+(.+?)\s+to\s+(.+?)\s+of\s+(.+)$/))) {
      var ssum = TE.sigmaSum(function (k) { return ev(m[3], { k: k }); }, Math.round(ev(m[1])), Math.round(ev(m[2])));
      return { answer: 'Σ[' + m[1] + ',' + m[2] + '] ' + m[3] + ' = ' + fmt(ssum) };
    }
    // Nth prime
    if ((m = low.match(/^(?:what is the\s+)?(\d+)(?:st|nd|rd|th)\s+prime\??$/))) {
      return { answer: 'p(' + m[1] + ') = ' + TE.nthPrime(m[1]) };
    }
    // X in binary/hex/octal
    if ((m = low.match(/^([0-9]+)\s+in\s+(binary|hex(?:adecimal)?|octal)$/))) {
      var nv = parseInt(m[1], 10), base = m[2][0] === 'b' ? 2 : (m[2][0] === 'h' ? 16 : 8);
      return { answer: m[1] + ' = ' + nv.toString(base).toUpperCase() + ' (' + m[2] + ')' };
    }
    // sqrt of X, X squared, X cubed
    if ((m = low.match(/^(?:square root|sqrt) of\s+(.+)$/))) return { answer: '√(' + m[1] + ') = ' + fmt(ev('sqrt(' + m[1] + ')')) };
    if ((m = low.match(/^(.+?)\s+squared$/))) return { answer: '(' + m[1] + ')² = ' + fmt(ev('(' + m[1] + ')^2')) };
    if ((m = low.match(/^(.+?)\s+cubed$/))) return { answer: '(' + m[1] + ')³ = ' + fmt(ev('(' + m[1] + ')^3')) };
    // trig of
    if ((m = low.match(/^(sin|cos|tan)\s+of\s+(.+)$/))) {
      CE.setAngleMode('rad');
      return { answer: m[1] + '(' + m[2] + ') = ' + fmt(ev(m[1] + '(' + m[2] + ')')) };
    }
    // what is / calculate / evaluate / bare expression
    if ((m = low.match(/^(?:what is|calculate|compute|evaluate|how much is)\s+(.+?)\??$/))) {
      return { answer: m[1] + ' = ' + fmt(ev(m[1])) };
    }
    // element lookup
    if ((m = low.match(/^(?:element\s+)?(?:atomic mass of|mass of)\s+([a-z]+|\d+)$/))) {
      var e = TE.elementInfo(m[1]);
      return { answer: e.name + ' atomic mass = ' + e.mass + ' u' };
    }
    if ((m = low.match(/^element\s+([a-z]+|\d+)$/))) {
      return { answer: TE.elementStr(TE.elementInfo(m[1])) };
    }
    // molar mass of compound like H2O
    if ((m = low.match(/^(?:molar mass of\s+)([A-Z][a-z]?\d*)+$/i))) {
      var formula = s.match(/molar mass of\s+(.+)$/i)[1].replace(/\s+/g, '');
      var total = 0, fm = formula.match(/([A-Z][a-z]?)(\d*)/g);
      if (!fm) throw new Error('bad formula');
      fm.forEach(function (part) {
        var pm = part.match(/([A-Z][a-z]?)(\d*)/);
        var el = TE.elementInfo(pm[1]);
        total += el.mass * (parseInt(pm[2] || '1', 10));
      });
      return { answer: 'M(' + formula + ') = ' + total.toFixed(3) + ' g/mol' };
    }
    // fallback: try as raw expression
    try {
      var v = ev(s);
      if (typeof v === 'number' && isFinite(v)) return { answer: s + ' = ' + fmt(v) };
    } catch (e) { }
    throw new Error("I don't understand yet. Try: 'integrate x^2 from 0 to 1', 'derivative of sin(x)', 'solve x^2=4', 'factor 360', 'is 97 prime', 'plot sin(x)'");
  }


  /* ================= Curve fitting ================= */
  // All take arrays of [x,y] pairs. Return {fn string, r2, params}.
  function polyFit(pairs, deg) {
    deg = deg || 2;
    var n = pairs.length;
    if (n < deg + 1) throw new Error('need ≥' + (deg + 1) + ' points');
    // normal equations: solve (X'X)c = X'y
    var m = deg + 1;
    var A = [], B = [];
    for (var i = 0; i < m; i++) { A[i] = []; for (var j = 0; j < m; j++) A[i][j] = 0; B[i] = 0; }
    pairs.forEach(function (p) {
      var x = p[0], y = p[1];
      for (var i = 0; i < m; i++) {
        for (var j = 0; j < m; j++) A[i][j] += Math.pow(x, i + j);
        B[i] += y * Math.pow(x, i);
      }
    });
    var c = solveLinear(A, B);
    var ymean = pairs.reduce(function (s, p) { return s + p[1]; }, 0) / n;
    var ssT = 0, ssR = 0;
    pairs.forEach(function (p) {
      var yh = 0;
      for (var i = 0; i < m; i++) yh += c[i] * Math.pow(p[0], i);
      ssT += (p[1] - ymean) * (p[1] - ymean);
      ssR += (p[1] - yh) * (p[1] - yh);
    });
    var r2 = ssT < 1e-300 ? 1 : 1 - ssR / ssT;
    var parts = [];
    for (var k = m - 1; k >= 0; k--) {
      var v = c[k];
      if (Math.abs(v) < 1e-12) continue;
      var t = Math.abs(v).toPrecision(6);
      if (k > 1) t += '*x^' + k; else if (k === 1) t += '*x';
      parts.push((v < 0 ? '- ' : (parts.length ? '+ ' : '')) + t);
    }
    return { fn: parts.join(' ') || '0', r2: r2, coeffs: c };
  }
  function solveLinear(A, B) {
    // Gaussian elimination with partial pivot
    var n = B.length;
    var M = A.map(function (row, i) { return row.concat([B[i]]); });
    for (var c = 0; c < n; c++) {
      var piv = c;
      for (var r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
      if (Math.abs(M[piv][c]) < 1e-300) throw new Error('singular (collinear?)');
      var tmp = M[c]; M[c] = M[piv]; M[piv] = tmp;
      for (var r2 = c + 1; r2 < n; r2++) {
        var f = M[r2][c] / M[c][c];
        for (var k = c; k <= n; k++) M[r2][k] -= f * M[c][k];
      }
    }
    var x = new Array(n);
    for (var i = n - 1; i >= 0; i--) {
      var s = M[i][n];
      for (var j = i + 1; j < n; j++) s -= M[i][j] * x[j];
      x[i] = s / M[i][i];
    }
    return x;
  }
  function expFit(pairs) {
    // y = a*e^(bx) -> ln y = ln a + bx
    var lp = pairs.filter(function (p) { return p[1] > 0; });
    if (lp.length < 2) throw new Error('need ≥2 points with y>0');
    var lr = linReg(lp.map(function (p) { return [p[0], Math.log(p[1])]; }));
    var a = Math.exp(lr.b), b = lr.m;
    var n = pairs.length, ymean = pairs.reduce(function (s, p) { return s + p[1]; }, 0) / n;
    var ssT = 0, ssR = 0;
    pairs.forEach(function (p) {
      var yh = a * Math.exp(b * p[0]);
      ssT += (p[1] - ymean) * (p[1] - ymean);
      ssR += (p[1] - yh) * (p[1] - yh);
    });
    return { fn: a.toPrecision(6) + '*exp(' + b.toPrecision(6) + '*x)', r2: ssT < 1e-300 ? 1 : 1 - ssR / ssT, a: a, b: b };
  }
  function powerFit(pairs) {
    // y = a*x^b -> ln y = ln a + b ln x
    var lp = pairs.filter(function (p) { return p[0] > 0 && p[1] > 0; });
    if (lp.length < 2) throw new Error('need ≥2 points with x>0,y>0');
    var lr = linReg(lp.map(function (p) { return [Math.log(p[0]), Math.log(p[1])]; }));
    var a = Math.exp(lr.b), b = lr.m;
    var n = pairs.length, ymean = pairs.reduce(function (s, p) { return s + p[1]; }, 0) / n;
    var ssT = 0, ssR = 0;
    pairs.forEach(function (p) {
      var yh = a * Math.pow(p[0], b);
      ssT += (p[1] - ymean) * (p[1] - ymean);
      ssR += (p[1] - yh) * (p[1] - yh);
    });
    return { fn: a.toPrecision(6) + '*x^' + b.toPrecision(6), r2: ssT < 1e-300 ? 1 : 1 - ssR / ssT, a: a, b: b };
  }

  var ELEMENTS = [
    [1,"H","Hydrogen",1.008,1,1,"nonmetal"],
    [2,"He","Helium",4.003,18,1,"noble"],
    [3,"Li","Lithium",6.94,1,2,"alkali"],
    [4,"Be","Beryllium",9.012,2,2,"alkaline"],
    [5,"B","Boron",10.81,13,2,"metalloid"],
    [6,"C","Carbon",12.011,14,2,"nonmetal"],
    [7,"N","Nitrogen",14.007,15,2,"nonmetal"],
    [8,"O","Oxygen",15.999,16,2,"nonmetal"],
    [9,"F","Fluorine",18.998,17,2,"halogen"],
    [10,"Ne","Neon",20.18,18,2,"noble"],
    [11,"Na","Sodium",22.99,1,3,"alkali"],
    [12,"Mg","Magnesium",24.305,2,3,"alkaline"],
    [13,"Al","Aluminium",26.982,13,3,"metal"],
    [14,"Si","Silicon",28.085,14,3,"metalloid"],
    [15,"P","Phosphorus",30.974,15,3,"nonmetal"],
    [16,"S","Sulfur",32.06,16,3,"nonmetal"],
    [17,"Cl","Chlorine",35.45,17,3,"halogen"],
    [18,"Ar","Argon",39.948,18,3,"noble"],
    [19,"K","Potassium",39.098,1,4,"alkali"],
    [20,"Ca","Calcium",40.078,2,4,"alkaline"],
    [21,"Sc","Scandium",44.956,3,4,"transition"],
    [22,"Ti","Titanium",47.867,4,4,"transition"],
    [23,"V","Vanadium",50.942,5,4,"transition"],
    [24,"Cr","Chromium",51.996,6,4,"transition"],
    [25,"Mn","Manganese",54.938,7,4,"transition"],
    [26,"Fe","Iron",55.845,8,4,"transition"],
    [27,"Co","Cobalt",58.933,9,4,"transition"],
    [28,"Ni","Nickel",58.693,10,4,"transition"],
    [29,"Cu","Copper",63.546,11,4,"transition"],
    [30,"Zn","Zinc",65.38,12,4,"transition"],
    [31,"Ga","Gallium",69.723,13,4,"metal"],
    [32,"Ge","Germanium",72.63,14,4,"metalloid"],
    [33,"As","Arsenic",74.922,15,4,"metalloid"],
    [34,"Se","Selenium",78.971,16,4,"nonmetal"],
    [35,"Br","Bromine",79.904,17,4,"halogen"],
    [36,"Kr","Krypton",83.798,18,4,"noble"],
    [37,"Rb","Rubidium",85.468,1,5,"alkali"],
    [38,"Sr","Strontium",87.62,2,5,"alkaline"],
    [39,"Y","Yttrium",88.906,3,5,"transition"],
    [40,"Zr","Zirconium",91.224,4,5,"transition"],
    [41,"Nb","Niobium",92.906,5,5,"transition"],
    [42,"Mo","Molybdenum",95.95,6,5,"transition"],
    [43,"Tc","Technetium",98,7,5,"transition"],
    [44,"Ru","Ruthenium",101.07,8,5,"transition"],
    [45,"Rh","Rhodium",102.91,9,5,"transition"],
    [46,"Pd","Palladium",106.42,10,5,"transition"],
    [47,"Ag","Silver",107.87,11,5,"transition"],
    [48,"Cd","Cadmium",112.41,12,5,"transition"],
    [49,"In","Indium",114.82,13,5,"metal"],
    [50,"Sn","Tin",118.71,14,5,"metal"],
    [51,"Sb","Antimony",121.76,15,5,"metalloid"],
    [52,"Te","Tellurium",127.6,16,5,"metalloid"],
    [53,"I","Iodine",126.9,17,5,"halogen"],
    [54,"Xe","Xenon",131.29,18,5,"noble"],
    [55,"Cs","Caesium",132.91,1,6,"alkali"],
    [56,"Ba","Barium",137.33,2,6,"alkaline"],
    [57,"La","Lanthanum",138.91,3,6,"lanthanide"],
    [58,"Ce","Cerium",140.12,3,6,"lanthanide"],
    [59,"Pr","Praseodymium",140.91,3,6,"lanthanide"],
    [60,"Nd","Neodymium",144.24,3,6,"lanthanide"],
    [61,"Pm","Promethium",145,3,6,"lanthanide"],
    [62,"Sm","Samarium",150.36,3,6,"lanthanide"],
    [63,"Eu","Europium",151.96,3,6,"lanthanide"],
    [64,"Gd","Gadolinium",157.25,3,6,"lanthanide"],
    [65,"Tb","Terbium",158.93,3,6,"lanthanide"],
    [66,"Dy","Dysprosium",162.5,3,6,"lanthanide"],
    [67,"Ho","Holmium",164.93,3,6,"lanthanide"],
    [68,"Er","Erbium",167.26,3,6,"lanthanide"],
    [69,"Tm","Thulium",168.93,3,6,"lanthanide"],
    [70,"Yb","Ytterbium",173.05,3,6,"lanthanide"],
    [71,"Lu","Lutetium",174.97,3,6,"lanthanide"],
    [72,"Hf","Hafnium",178.49,4,6,"transition"],
    [73,"Ta","Tantalum",180.95,5,6,"transition"],
    [74,"W","Tungsten",183.84,6,6,"transition"],
    [75,"Re","Rhenium",186.21,7,6,"transition"],
    [76,"Os","Osmium",190.23,8,6,"transition"],
    [77,"Ir","Iridium",192.22,9,6,"transition"],
    [78,"Pt","Platinum",195.08,10,6,"transition"],
    [79,"Au","Gold",196.97,11,6,"transition"],
    [80,"Hg","Mercury",200.59,12,6,"transition"],
    [81,"Tl","Thallium",204.38,13,6,"metal"],
    [82,"Pb","Lead",207.2,14,6,"metal"],
    [83,"Bi","Bismuth",208.98,15,6,"metal"],
    [84,"Po","Polonium",209,16,6,"metalloid"],
    [85,"At","Astatine",210,17,6,"halogen"],
    [86,"Rn","Radon",222,18,6,"noble"],
    [87,"Fr","Francium",223,1,7,"alkali"],
    [88,"Ra","Radium",226,2,7,"alkaline"],
    [89,"Ac","Actinium",227,3,7,"actinide"],
    [90,"Th","Thorium",232.04,3,7,"actinide"],
    [91,"Pa","Protactinium",231.04,3,7,"actinide"],
    [92,"U","Uranium",238.03,3,7,"actinide"],
    [93,"Np","Neptunium",237,3,7,"actinide"],
    [94,"Pu","Plutonium",244,3,7,"actinide"],
    [95,"Am","Americium",243,3,7,"actinide"],
    [96,"Cm","Curium",247,3,7,"actinide"],
    [97,"Bk","Berkelium",247,3,7,"actinide"],
    [98,"Cf","Californium",251,3,7,"actinide"],
    [99,"Es","Einsteinium",252,3,7,"actinide"],
    [100,"Fm","Fermium",257,3,7,"actinide"],
    [101,"Md","Mendelevium",258,3,7,"actinide"],
    [102,"No","Nobelium",259,3,7,"actinide"],
    [103,"Lr","Lawrencium",266,3,7,"actinide"],
    [104,"Rf","Rutherfordium",267,4,7,"transition"],
    [105,"Db","Dubnium",268,5,7,"transition"],
    [106,"Sg","Seaborgium",269,6,7,"transition"],
    [107,"Bh","Bohrium",270,7,7,"transition"],
    [108,"Hs","Hassium",277,8,7,"transition"],
    [109,"Mt","Meitnerium",278,9,7,"transition"],
    [110,"Ds","Darmstadtium",281,10,7,"transition"],
    [111,"Rg","Roentgenium",282,11,7,"transition"],
    [112,"Cn","Copernicium",285,12,7,"transition"],
    [113,"Nh","Nihonium",286,13,7,"metal"],
    [114,"Fl","Flerovium",289,14,7,"metal"],
    [115,"Mc","Moscovium",290,15,7,"metal"],
    [116,"Lv","Livermorium",293,16,7,"metal"],
    [117,"Ts","Tennessine",294,17,7,"halogen"],
    [118,"Og","Oganesson",294,18,7,"noble"],
  ];
  function elementInfo(q) {
    q = String(q).trim().toLowerCase();
    var el = null;
    if (/^\d+$/.test(q)) {
      var n = parseInt(q, 10);
      el = ELEMENTS[n - 1] || null;
    } else {
      for (var i = 0; i < ELEMENTS.length; i++) {
        if (ELEMENTS[i][1].toLowerCase() === q || ELEMENTS[i][2].toLowerCase() === q) { el = ELEMENTS[i]; break; }
      }
    }
    if (!el) throw new Error('unknown element: ' + q);
    return { n: el[0], sym: el[1], name: el[2], mass: el[3], group: el[4], period: el[5], cat: el[6] };
  }
  function elementStr(e) {
    return e.name + ' (' + e.sym + '), Z=' + e.n + ', mass=' + e.mass + ' u, group ' + e.group + ', period ' + e.period + ', ' + e.cat;
  }

  /* ================= ODE solver (RK4) ================= */
  function rk4(f, x0, y0, x1, n) {
    n = Math.round(n) || 200;
    if (n < 1 || n > 10000) throw new Error('steps must be 1..10000');
    var h = (x1 - x0) / n, x = x0, y = y0, pts = [[x, y]];
    for (var i = 0; i < n; i++) {
      var k1 = f(x, y), k2 = f(x + h / 2, y + h * k1 / 2),
          k3 = f(x + h / 2, y + h * k2 / 2), k4 = f(x + h, y + h * k3);
      if (![k1, k2, k3, k4].every(isFinite)) throw new Error('solution blew up (non-finite)');
      y += h * (k1 + 2 * k2 + 2 * k3 + k4) / 6;
      x += h;
      pts.push([x, y]);
    }
    return pts;
  }

  /* ================= Eigenvalues (2x2) ================= */
  function eigen2(M) {
    if (M.length !== 2 || M[0].length !== 2) throw new Error('needs 2x2 matrix');
    var tr = M[0][0] + M[1][1], det = M[0][0] * M[1][1] - M[0][1] * M[1][0];
    var disc = tr * tr - 4 * det;
    if (disc >= 0) {
      var s = Math.sqrt(disc);
      return [C((tr + s) / 2, 0), C((tr - s) / 2, 0)];
    }
    var s2 = Math.sqrt(-disc);
    return [C(tr / 2, s2 / 2), C(tr / 2, -s2 / 2)];
  }

  /* ================= Truth tables ================= */
  function truthTable(src) {
    var toks = [], i = 0;
    src = String(src).replace(/\s+/g, '');
    while (i < src.length) {
      var c = src[i];
      if (/[A-Za-z]/.test(c)) { toks.push({ t: 'v', v: c.toUpperCase() }); i++; }
      else if ('!&|^()'.indexOf(c) >= 0) { toks.push({ t: 'o', v: c }); i++; }
      else throw new Error('bad character: ' + c);
    }
    var vars = [];
    toks.forEach(function (t) { if (t.t === 'v' && vars.indexOf(t.v) < 0) vars.push(t.v); });
    if (!vars.length) throw new Error('no variables');
    if (vars.length > 6) throw new Error('too many variables (max 6)');
    var p = 0;
    function pk() { return toks[p]; }
    function nx() { return toks[p++]; }
    function exO(v) { var t = nx(); if (!t || t.t !== 'o' || t.v !== v) throw new Error('expected ' + v); }
    function eOr() {
      var v = eXor();
      while (pk() && pk().t === 'o' && pk().v === '|') { nx(); var r = eXor(); v = { t: '|', l: v, r: r }; }
      return v;
    }
    function eXor() {
      var v = eAnd();
      while (pk() && pk().t === 'o' && pk().v === '^') { nx(); var r = eAnd(); v = { t: '^', l: v, r: r }; }
      return v;
    }
    function eAnd() {
      var v = eNot();
      while (pk() && pk().t === 'o' && pk().v === '&') { nx(); var r = eNot(); v = { t: '&', l: v, r: r }; }
      return v;
    }
    function eNot() {
      if (pk() && pk().t === 'o' && pk().v === '!') { nx(); return { t: '!', x: eNot() }; }
      return ePrim();
    }
    function ePrim() {
      var t = nx();
      if (!t) throw new Error('unexpected end');
      if (t.t === 'v') return t;
      if (t.t === 'o' && t.v === '(') { var v = eOr(); exO(')'); return v; }
      throw new Error('unexpected token');
    }
    var ast = eOr();
    if (p < toks.length) throw new Error('trailing input');
    function ev(n, env) {
      switch (n.t) {
        case 'v': return env[n.v];
        case '!': return !ev(n.x, env);
        case '&': return ev(n.l, env) && ev(n.r, env);
        case '|': return ev(n.l, env) || ev(n.r, env);
        case '^': return !!(ev(n.l, env) !== ev(n.r, env));
      }
    }
    var rows = [], n = vars.length;
    for (var k = 0; k < (1 << n); k++) {
      var env = {}, row = [];
      for (var j = 0; j < n; j++) { env[vars[j]] = !!(k & (1 << (n - 1 - j))); row.push(env[vars[j]] ? 1 : 0); }
      row.push(ev(ast, env) ? 1 : 0);
      rows.push(row);
    }
    return { vars: vars, rows: rows };
  }

  /* ================= Constants ================= */
  var CONSTANTS_LIB = [
    ['c', 'speed of light', 299792458, 'm/s'],
    ['h', 'Planck constant', 6.62607015e-34, 'J·s'],
    ['ħ', 'reduced Planck', 1.054571817e-34, 'J·s'],
    ['G', 'gravitational constant', 6.6743e-11, 'm³/kg·s²'],
    ['e', 'elementary charge', 1.602176634e-19, 'C'],
    ['mₑ', 'electron mass', 9.1093837015e-31, 'kg'],
    ['mₚ', 'proton mass', 1.67262192369e-27, 'kg'],
    ['Nₐ', 'Avogadro constant', 6.02214076e23, '1/mol'],
    ['k', 'Boltzmann constant', 1.380649e-23, 'J/K'],
    ['R', 'gas constant', 8.314462618, 'J/mol·K'],
    ['ε₀', 'vacuum permittivity', 8.8541878128e-12, 'F/m'],
    ['μ₀', 'vacuum permeability', 1.25663706212e-6, 'N/A²'],
    ['α', 'fine-structure const', 7.2973525693e-3, ''],
    ['σ', 'Stefan–Boltzmann', 5.670374419e-8, 'W/m²K⁴'],
    ['g', 'standard gravity', 9.80665, 'm/s²'],
    ['φ', 'golden ratio', 1.618033988749895, ''],
    ['mₙ', 'neutron mass', 1.67492749804e-27, 'kg'],
    ['u', 'atomic mass unit', 1.6605390666e-27, 'kg'],
    ['R∞', 'Rydberg constant', 10973731.56816, '1/m'],
    ['a₀', 'Bohr radius', 5.29177210903e-11, 'm'],
    ['b', "Wien's constant", 2.897771955e-3, 'm·K'],
    ['kₑ', 'Coulomb constant', 8.9875517923e9, 'N·m²/C²'],
    ['Φ₀', 'flux quantum', 2.067833848e-15, 'Wb'],
    ['μ_B', 'Bohr magneton', 9.2740100783e-24, 'J/T'],
    ['eV', 'electron volt', 1.602176634e-19, 'J'],
    ['ly', 'light year', 9.4607304725808e15, 'm'],
    ['au', 'astronomical unit', 149597870700, 'm'],
    ['pc', 'parsec', 3.08567758149137e16, 'm']
  ];

  return {
    parseProg: parseProg, fmtProg: fmtProg, signed: signed, progOp: progOp,
    convertUnits: convertUnits, unitCategories: unitCategories, unitsIn: unitsIn,
    mAdd: mAdd, mSub: mSub, mMul: mMul, mDet: mDet, mInv: mInv, mTranspose: mTranspose,
    parseList: parseList, sSum: sSum, sMean: sMean, sMedian: sMedian, sMode: sMode,
    sVarP: sVarP, sVarS: sVarS, sMin: sMin, sMax: sMax,
    solveQuad: solveQuad, solveLin2: solveLin2, solveLin3: solveLin3,
    numDeriv: numDeriv, numInteg: numInteg, findRoot: findRoot, sigmaSum: sigmaSum,
    isPrime: isPrime, primeFactors: primeFactors, linReg: linReg, toFraction: toFraction,
    C: C, cAdd: cAdd, cSub: cSub, cMul: cMul, cDiv: cDiv, cMag: cMag, cArg: cArg, cConj: cConj,
    cPow: cPow, cParse: cParse, cStr: cStr,
    tvmSolve: tvmSolve, erf: erf, normalPDF: normalPDF, normalCDF: normalCDF,
    binomPMF: binomPMF, binomCDF: binomCDF, poissonPMF: poissonPMF,
    vDot: vDot, vCross: vCross, vMag: vMag, vAngle: vAngle,
    modPow: modPow, modInv: modInv, totient: totient, jdn: jdn, fromJdn: fromJdn,
    daysBetween: daysBetween, addDays: addDays,
    triSSS: triSSS, triSAS: triSAS, triASA: triASA, numLimit: numLimit, rk4: rk4, eigen2: eigen2, truthTable: truthTable,
    cExp: cExp, cSin: cSin, cCos: cCos, cTan: cTan, cLog: cLog, cSqrt: cSqrt, cPowC: cPowC, cEvaluate: cEvaluate,
    unitCalc: unitCalc, fmtUnit: fmtUnit, parseUnitExpr: parseUnitExpr,
    polyRoots: polyRoots, newtonSystem: newtonSystem, doubleInteg: doubleInteg,
    laplaceStr: laplaceStr, solveIneq: solveIneq, dft: dft, contFrac: contFrac, nthPrime: nthPrime, primePi: primePi,
    nlAsk: nlAsk, polyFit: polyFit, expFit: expFit, powerFit: powerFit,
    elementInfo: elementInfo, elementStr: elementStr,
    CONSTANTS_LIB: CONSTANTS_LIB
  };
})();

	/* Calculator grounding (Stanley, 2026-12-25): the STANBEYOND
	 * Labs Calculator as an active internal part of the Pseudo-AI,
	 * not a callable tool. No tool-call round trip, no model
	 * discretion: Brain.process and MlBrain.finalizeAnswer run
	 * numeric perception deterministically, exact results enter
	 * the DEQ latent + protected values, the verification gate
	 * corrects/hedges untraced numerals, and verified traces are
	 * written to Titans (brain + Chimera branch). Mirrors
	 * KeimKern src/calc_grounding.rs. JS engines are the original
	 * calculator engines embedded verbatim above (float64
	 * arithmetic; formatResult rounds to 12 significant digits;
	 * programmer ops are BigInt-exact). Plot requests are not
	 * rendered by grounding (documented, like KeimKern). */
	function calcNormalizeText(text) {
		/* Fullwidth digits/letters/punctuation -> ASCII, one
		 * UTF-16 unit to one, so indices are preserved. */
		return String(text == null ? '' : text).replace(
			/[０-９Ａ-Ｚａ-ｚ．％＋－＊／＝（）]/g, function (c) {
				return String.fromCharCode(c.charCodeAt(0) - 0xfee0);
			});
	}
	var CALC_WORD_ONES = {
		zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5,
		six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11,
		twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
		sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
	};
	var CALC_WORD_TENS = {
		twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
		seventy: 70, eighty: 80, ninety: 90,
	};
	var CALC_WORD_SCALES = {
		hundred: 100, thousand: 1000, million: 1000000,
		billion: 1000000000, trillion: 1000000000000,
	};
	function calcIsNumberWord(w) {
		return w in CALC_WORD_ONES || w in CALC_WORD_TENS ||
			w in CALC_WORD_SCALES;
	}
	function calcParseWordNumeral(words) {
		if (!words || !words.length) return null;
		var sign = 1, i = 0;
		if (words[0] === 'negative' || words[0] === 'minus') {
			sign = -1; i = 1;
		}
		if (words[i] === 'a' || words[i] === 'an') i++;
		var pointAt = words.indexOf('point', i);
		var intWords = pointAt === -1 ? words.slice(i)
			: words.slice(i, pointAt);
		if (!intWords.length) return null;
		var result = 0, current = 0, seen = false, lastScale = 1;
		for (var j = 0; j < intWords.length; j++) {
			var w = intWords[j];
			if (w === 'and') {
				if (!seen) return null;
				continue;
			}
			if (w in CALC_WORD_ONES) { current += CALC_WORD_ONES[w]; }
			else if (w in CALC_WORD_TENS) { current += CALC_WORD_TENS[w]; }
			else if (w === 'hundred') {
				current = (current || 1) * 100;
			} else if (w in CALC_WORD_SCALES) {
				var scale = CALC_WORD_SCALES[w];
				if (scale >= lastScale && seen && current === 0) {
					return null;
				}
				result += (current || 1) * scale;
				current = 0; lastScale = scale;
			} else return null;
			seen = true;
		}
		if (!seen) return null;
		var value = result + current;
		if (pointAt !== -1) {
			var frac = words.slice(pointAt + 1);
			if (!frac.length) return null;
			var digits = '';
			for (var k = 0; k < frac.length; k++) {
				if (!(frac[k] in CALC_WORD_ONES) ||
					CALC_WORD_ONES[frac[k]] > 9) return null;
				digits += String(CALC_WORD_ONES[frac[k]]);
			}
			value += parseFloat('0.' + digits);
		}
		value *= sign;
		return isFinite(value) ? value : null;
	}
	function calcWordNumeralSpans(s) {
		var spans = [];
		if (!/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|trillion)\b/i.test(s)) {
			return spans;
		}
			var wordRe = /[A-Za-z]+(?:-[A-Za-z]+)*/g, wm;
			var words = [];
			while ((wm = wordRe.exec(s)) !== null) {
				var parts = wm[0].toLowerCase().split('-');
				var at = wm.index;
				parts.forEach(function (p) {
					words.push({ word: p, at: at, end: at + p.length });
					at += p.length + 1;
				});
			}
			for (var wi = 0; wi < words.length; wi++) {
				var w0 = words[wi].word;
				var startsWord = calcIsNumberWord(w0) ||
					((w0 === 'negative' || w0 === 'minus') &&
						wi + 1 < words.length &&
						calcIsNumberWord(words[wi + 1].word)) ||
					((w0 === 'a' || w0 === 'an') && wi + 1 < words.length &&
						(words[wi + 1].word in CALC_WORD_SCALES));
				if (!startsWord) continue;
				var seq = [w0], end = words[wi].end, j = wi + 1;
				while (j < words.length) {
					var w = words[j].word;
					var prevWord = seq[seq.length - 1];
					/* Words of one numeral are adjacent (space or
					 * hyphen), never separated by prose/punctuation. */
					if (!/^[\s-]$/.test(s.slice(end, words[j].at))) break;
					if (calcIsNumberWord(w)) {
						seq.push(w); end = words[j].end; j++;
					} else if (w === 'and' &&
						(prevWord in CALC_WORD_SCALES) &&
						j + 1 < words.length &&
						(words[j + 1].word in CALC_WORD_ONES ||
							words[j + 1].word in CALC_WORD_TENS)) {
						seq.push(w); end = words[j].end; j++;
					} else if (w === 'point' && j + 1 < words.length &&
						(words[j + 1].word in CALC_WORD_ONES) &&
						CALC_WORD_ONES[words[j + 1].word] <= 9) {
						seq.push(w); end = words[j].end; j++;
						while (j < words.length &&
							(words[j].word in CALC_WORD_ONES) &&
							CALC_WORD_ONES[words[j].word] <= 9 &&
							/^[\s-]$/.test(s.slice(end, words[j].at))) {
							seq.push(words[j].word);
							end = words[j].end; j++;
						}
						break;
					} else break;
				}
				if (calcParseWordNumeral(seq) !== null) {
					spans.push({ tok: s.slice(words[wi].at, end),
						at: words[wi].at, end: end,
						value: calcParseWordNumeral(seq) });
					wi = j - 1;
				}
			}
		return spans;
	}
	function calcNumeralsIn(text) {
		var s = calcNormalizeText(text), found = [], i = 0;
		while (i < s.length) {
			var c = s[i];
			var prev = i > 0 ? s[i - 1] : '';
			var isDigit = c >= '0' && c <= '9';
			var prevWord = (prev >= '0' && prev <= '9') ||
				(prev >= 'a' && prev <= 'z') ||
				(prev >= 'A' && prev <= 'Z') || prev === '_' ||
				prev === '.';
			var nextDigit = i + 1 < s.length &&
				s[i + 1] >= '0' && s[i + 1] <= '9';
			var signStart = (c === '-' || c === '+') &&
				i + 1 < s.length && (nextDigit || s[i + 1] === '.') &&
				!prevWord;
			var starts = isDigit ||
				(c === '.' && nextDigit && !prevWord) || signStart;
			if (!starts) { i++; continue; }
			var start = i;
			if (c === '-' || c === '+') i++;
			var based = null;
			if (s[i] === '0' && i + 1 < s.length &&
				'xboXBO'.indexOf(s[i + 1]) !== -1) {
				var rest = s.slice(i, i + 66);
				based = rest.match(/^0[xX][0-9a-fA-F]+/) ||
					rest.match(/^0[bB][01]+/) ||
					rest.match(/^0[oO][0-7]+/);
			}
			if (based && !prevWord) {
				i += based[0].length;
			} else {
				var seenDot = false;
				while (i < s.length) {
					var d = s[i];
					if ((d >= '0' && d <= '9') || d === ',') i++;
					else if (d === '.' && !seenDot) { seenDot = true; i++; }
					else break;
				}
				/* Scientific notation is part of the numeral,
				 * never a separate operand. */
				if (i < s.length && (s[i] === 'e' || s[i] === 'E')) {
					var eEnd = i + 1;
					if (eEnd < s.length &&
						(s[eEnd] === '+' || s[eEnd] === '-')) eEnd++;
					var eDigits = eEnd;
					while (eDigits < s.length && s[eDigits] >= '0' &&
						s[eDigits] <= '9') eDigits++;
					if (eDigits > eEnd) i = eDigits;
				}
			}
			if (i < s.length && s[i] === '%') i++;
			var tok = s.slice(start, i).replace(/[.,]+(%?)$/, '$1');
			if (/[0-9]/.test(tok)) found.push({ tok: tok, at: start });
		}
		calcWordNumeralSpans(s).forEach(function (span) {
			found.push({ tok: span.tok, at: span.at });
		});
		found.sort(function (a, b) { return a.at - b.at; });
		return found.map(function (f) { return f.tok; });
	}
	function calcNumeralValue(tok) {
		var s = calcNormalizeText(tok).trim();
		if (!s) return null;
		var percent = false;
		if (/%$/.test(s)) { percent = true; s = s.slice(0, -1).trim(); }
		var sign = 1;
		if (/^[+-]/.test(s)) {
			sign = s[0] === '-' ? -1 : 1;
			s = s.slice(1);
		}
		var v = null, m;
		if ((m = s.match(/^0[xX]([0-9a-fA-F]+)$/))) {
			v = parseInt(m[1], 16);
		} else if ((m = s.match(/^0[bB]([01]+)$/))) {
			v = parseInt(m[1], 2);
		} else if ((m = s.match(/^0[oO]([0-7]+)$/))) {
			v = parseInt(m[1], 8);
		} else if (/^(?:\d[\d,]*(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/
			.test(s)) {
			v = parseFloat(s.replace(/,/g, ''));
		} else {
			/* Re-attach the sign for word numerals. */
			var words = s.toLowerCase().split(/[\s-]+/).filter(Boolean);
			if (sign < 0) words.unshift('negative');
			v = calcParseWordNumeral(words);
			sign = 1;
		}
		if (v === null || !isFinite(v)) return null;
		v *= sign;
		if (percent) v /= 100;
		return isFinite(v) ? v : null;
	}
	function calcValuesMatch(a, b) {
		if (typeof a !== 'number' || typeof b !== 'number' ||
			!isFinite(a) || !isFinite(b)) return false;
		if (a === b) return true;
		/* Integers must match exactly at any scale: a relative
		 * tolerance at 1e12 would bless off-by-hundreds. */
		if (Number.isInteger(a) && Number.isInteger(b)) return false;
		var scale = Math.max(Math.abs(a), Math.abs(b), 1);
		return Math.abs(a - b) <= Math.max(1e-9, scale * 1e-12);
	}
	function calcFormatValue(v) {
		if (Number.isInteger(v) && Math.abs(v) < 1e21) return String(v);
		return CalcEngine.formatResult(v);
	}
	/* Evaluate with grounding-level literals the embedded
	 * engine does not tokenize: 0x/0b/0o and postfix percent
	 * (50% = 0.5; 10%3 stays modulo). */
	function calcEvaluate(expr) {
		var s = calcNormalizeText(expr);
		/* Thousands separators are part of the numeral
		 * (1,000 + 250), never argument separators here. */
		var prevComma;
		do {
			prevComma = s;
			s = s.replace(/(\d),(?=\d{3}(?:\D|$))/g, '$1');
		} while (s !== prevComma);
		s = s
			.replace(/\b0[xX]([0-9a-fA-F]+)/g, function (_, h) {
				return '(' + parseInt(h, 16) + ')';
			})
			.replace(/\b0[bB]([01]+)/g, function (_, h) {
				return '(' + parseInt(h, 2) + ')';
			})
			.replace(/\b0[oO]([0-7]+)/g, function (_, h) {
				return '(' + parseInt(h, 8) + ')';
			})
			.replace(/(\d+(?:\.\d*)?|\.\d+)%(?=\s*(?:$|[+\-*/^),]))/g,
				'(($1)/100)')
			.replace(/\)%(?=\s*(?:$|[+\-*/^),]))/g, ')/100');
		return CalcEngine.evaluate(s);
	}
	/* Dates, phone numbers, SSNs and version strings are not
	 * subtraction/division. Mask them (length-preserving)
	 * before any arithmetic perception; a real date-diff
	 * question is handled separately from the original text. */
	function calcMaskNonArithmetic(text) {
		var s = calcNormalizeText(text);
		function blank(m) { return m.replace(/./g, ' '); }
		s = s.replace(/\b\d{4}-\d{1,2}-\d{1,2}(?:[T ]\d{1,2}:\d{2}(?::\d{2})?)?\b/g, blank);
		s = s.replace(/\b(?:\d{4}\/\d{1,2}\/\d{1,2}|\d{1,2}\/\d{1,2}\/\d{2,4})\b/g, blank);
		s = s.replace(/(?:\+\d{1,3}[-. ]?)?(?:\(\d{3}\)|\d{3})[-. ]\d{3}[-. ]\d{4}\b/g, blank);
		s = s.replace(/\b\d{3}-\d{2}-\d{4}\b/g, blank);
		s = s.replace(/\bversion\s+\d+(?:\.\d+)+(?:[-+][0-9A-Za-z.-]+)?\b/gi,
			function (m) {
				var at = m.search(/\d/);
				return m.slice(0, at) + blank(m.slice(at));
			});
		s = s.replace(/\bv?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*)?\b/gi, blank);
		s = s.replace(/\bv\d+(?:\.\d+)+\b/gi, blank);
		return s;
	}
	/* Word numerals as digits for NL/expression perception
	 * ("forty-two plus eight" -> "42 plus eight"). */
	function calcWordsToDigits(text) {
		var s = String(text == null ? '' : text);
		var spans = calcWordNumeralSpans(s);
		for (var i = spans.length - 1; i >= 0; i--) {
			s = s.slice(0, spans[i].at) + '(' + spans[i].value + ')' +
				s.slice(spans[i].end);
		}
		return s;
	}
	var CALC_FUNCTIONS = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan',
		'sqrt', 'cbrt', 'ln', 'log', 'log2', 'exp', 'abs', 'floor',
		'ceil', 'round', 'ncr', 'npr', 'gcd', 'lcm', 'gamma'];
	var CALC_FN_RE = new RegExp(
		'\\b(?:' + CALC_FUNCTIONS.join('|') + ')\\s*\\(', 'i');
	function calcExpressionCandidates(text) {
		var s = calcMaskNonArithmetic(
			truncateSafe(text, 8192));
		var tokenRe = new RegExp(
			'\\s*(?:(' + CALC_FUNCTIONS.join('|') + ')\\b' +
			'|(pi|tau|phi|e)\\b' +
			'|(0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+' +
			'|(?:\\d[\\d,]*(?:\\.\\d*)?|\\.\\d+)' +
			'(?:[eE][+-]?\\d+)?%?(?![0-9]))' +
			'|([+\\-*/^%!(),×÷−])' +
			'|([^\\s]))', 'gi');
		var out = [], seq = [], m;
		function flush() {
			var toks = seq.slice();
			seq = [];
			while (toks.length &&
				/^[+*/^%,)]$/.test(toks[0].text)) toks.shift();
			while (toks.length &&
				/^[+\-*/^%(,]$/.test(toks[toks.length - 1].text)) {
				toks.pop();
			}
			if (!toks.length) return;
			var expr = toks.map(function (t) { return t.text; }).join('');
			if (expr.length < 3 || expr.length > 256) return;
			if (!toks.some(function (t) { return t.kind === 'num'; })) {
				return;
			}
			var hasOp = toks.some(function (t) {
				return t.kind === 'fn' ||
					(t.kind === 'op' && t.text !== '(' &&
						t.text !== ')' && t.text !== ',');
			});
			if (!hasOp) return;
			var depth = 0;
			for (var i = 0; i < toks.length; i++) {
				if (toks[i].text === '(') depth++;
				if (toks[i].text === ')') depth--;
				if (depth < 0) return;
				var a = toks[i], b = toks[i + 1];
				if (b && a.kind === 'op' && b.kind === 'op' &&
					'*/^%'.indexOf(a.text) !== -1 &&
					'*/^%!'.indexOf(b.text) !== -1) return;
			}
			if (depth !== 0) return;
			if (out.indexOf(expr) === -1 && out.length < 32) {
				out.push(expr);
			}
		}
		while ((m = tokenRe.exec(s)) !== null) {
			var kind = m[1] ? 'fn' : m[2] ? 'const' : m[3] ? 'num'
				: m[4] ? 'op' : 'other';
			var tokText = m[1] || m[2] || m[3] || m[4] || m[5];
			if (kind === 'other') { flush(); continue; }
			if (kind === 'op' && tokText === ',' &&
				!seq.some(function (t) { return t.text === '('; })) {
				flush(); continue;
			}
			var prevTok = seq[seq.length - 1];
			/* Adjacent numerals are not an expression (4 999). */
			if (prevTok && prevTok.kind === 'num' && kind === 'num') {
				flush();
			}
			seq.push({ kind: kind, text: tokText });
			if (seq.length > 128) flush();
		}
		flush();
		return out;
	}
	function calcLooksLikeMath(query) {
		query = calcDeLatex(query);
		if (calcPerceiveDateDiff(query)) return true;
		if (calcPerceiveWordProblem(query) ||
				calcPerceiveEquation(query)) return true;
		var q = calcWordsToDigits(calcMaskNonArithmetic(query))
			.toLowerCase();
		if (!/[0-9]/.test(q)) return false;
		if (/\b(plus|minus|times|divided|percent|sqrt|square root|derivative|integrate|integral|expand|factor|prime|convert|how many|how much|calculate|compute|what is)\b/.test(q)) {
			return true;
		}
		/* Bare percent-of ("15% of 200") is arithmetic even
		 * without a question cue; masked dates/phones leave
		 * no operand after "of", so they stay excluded. */
		if (/[0-9]\s*(?:%|percent)\s+of\s+[-+(]?\s*[0-9]/.test(q)) {
			return true;
		}
		/* A binary operator needs operands on both sides: the
		 * masked remainder of "2026-12-25 + 5" is not math. */
		return /(?:[0-9%]|\))\s*[-+*/^%×÷]\s*[-+(]?\s*(?:[0-9]|sqrt|sin|cos|tan|ln|log|exp|abs|floor|ceil|round|gamma)/.test(q) ||
			/\b(?:sqrt|sin|cos|tan|ln|log|exp|abs|floor|ceil|round|gamma)\s*\(/.test(q) ||
			/[0-9]\s*!/.test(q);
	}
	var CALC_UNIT_ALIASES = {
		kilometer: 'km', kilometers: 'km', kilometre: 'km', kilometres: 'km',
		mile: 'mi', miles: 'mi', meter: 'm', meters: 'm', metre: 'm', metres: 'm',
		centimeter: 'cm', centimeters: 'cm', millimeter: 'mm', millimeters: 'mm',
		foot: 'ft', feet: 'ft', inch: 'in', inches: 'in', yard: 'yd', yards: 'yd',
		kilogram: 'kg', kilograms: 'kg', gram: 'g', grams: 'g',
		pound: 'lb', pounds: 'lb', ounce: 'oz', ounces: 'oz', tonne: 't', tonnes: 't',
		hour: 'h', hours: 'h', minute: 'min', minutes: 'min',
		second: 's', seconds: 's', day: 'd', days: 'd', week: 'wk', weeks: 'wk',
		year: 'yr', years: 'yr', fahrenheit: 'F', celsius: 'C', kelvin: 'K',
		liter: 'L', liters: 'L', litre: 'L', litres: 'L', gallon: 'gal', gallons: 'gal',
		megabyte: 'MB', megabytes: 'MB', gigabyte: 'GB', gigabytes: 'GB',
		kilobyte: 'KB', kilobytes: 'KB', byte: 'B', bytes: 'B'
	};
	function calcUnitSymbol(word) {
		var w = String(word || '').replace(/°/g, '');
		return CALC_UNIT_ALIASES[w.toLowerCase()] || w;
	}
	function calcPerceiveUnitConversion(query) {
		var m = calcWordsToDigits(calcMaskNonArithmetic(query)).match(
			/(?:convert\s+)?(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*([A-Za-z°][A-Za-z°/]*)\s+(?:to|in|into)\s+([A-Za-z°][A-Za-z°/]*)/i);
		if (!m) return null;
		var value = parseFloat(m[1]);
		var from = calcUnitSymbol(m[2]), to = calcUnitSymbol(m[3]);
		if (from === to) return null;
		var cats = ToolsEngine.unitCategories();
		for (var i = 0; i < cats.length; i++) {
			try {
				var converted = ToolsEngine.convertUnits(value, from, to, cats[i]);
				if (!isFinite(converted)) continue;
				var text = calcFormatValue(converted);
				return {
					source: m[0].trim(), value: converted,
					resultText: text + ' ' + to,
					answerText: m[1] + ' ' + from + ' = ' + text + ' ' + to,
				};
			} catch (e) { /* try next category */ }
		}
		return null;
	}
	function calcValidDate(y, mo, d) {
		if (!(y >= 1 && y <= 9999 && mo >= 1 && mo <= 12 && d >= 1)) {
			return false;
		}
		var leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
		var days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30,
			31, 30, 31];
		return d <= days[mo - 1];
	}
	function calcPerceiveDateDiff(query) {
		var q = calcNormalizeText(query);
		var m = q.match(
			/(\d{4})-(\d{2})-(\d{2})\s+(?:to|and|until|through|-)\s+(\d{4})-(\d{2})-(\d{2})/);
		if (!m || !/day|between|from|until|long/i.test(q)) return null;
		/* Real calendar dates only: 2026-02-30 is not a date
		 * and must never produce a day count. */
		if (!calcValidDate(+m[1], +m[2], +m[3]) ||
			!calcValidDate(+m[4], +m[5], +m[6])) return null;
		var days;
		try {
			days = ToolsEngine.daysBetween(
				{ y: +m[1], m: +m[2], d: +m[3] },
				{ y: +m[4], m: +m[5], d: +m[6] });
		} catch (e) { return null; }
		if (!isFinite(days)) return null;
		return {
			source: m[0], value: days, resultText: String(days) + ' days',
			answerText: 'From ' + m[1] + '-' + m[2] + '-' + m[3] + ' to ' +
				m[4] + '-' + m[5] + '-' + m[6] + ' is ' + days + ' days.',
		};
	}
	function calcTraceValue(answerText) {
		var s = String(answerText);
		var eq = s.lastIndexOf('=');
		if (eq >= 0) {
			/* Exact value from the expression itself, never
			 * from the 12-significant-digit result text
			 * (1000000000000+1 must not trace as 1e12). */
			var lhs = s.slice(0, eq).trim();
			if (/^[0-9A-Za-z_+\-*/^%().,! ×÷−]+$/.test(lhs) &&
				/[+\-*/^%!×÷−]|\b(?:sqrt|sin|cos|tan|ln|log|exp|abs|floor|ceil|round|gamma)\s*\(/.test(lhs)) {
				try {
					var v = calcEvaluate(lhs);
					if (isFinite(v)) return v;
				} catch (e) { /* fall through to result text */ }
			}
		}
		var nums = calcNumeralsIn(eq >= 0 ? s.slice(eq + 1) : s);
		return nums.length ? calcNumeralValue(nums[0]) : null;
	}
	/** Numeric perception: compute everything numeric in the query,
	 * deterministically. Unit/date first (nlAsk's own unit phrasing
	 * returns an identity in the original engine — grounding must
	 * never inject that), then NL ask, then explicit expressions.
	 * Date/phone/version patterns are masked out of arithmetic. */

	/* MATH-style LaTeX -> plain arithmetic text for perception
	 * only (draft correction keeps original indices and does
	 * not use this): \frac{a}{b}, \sqrt{a}, \times, \cdot,
	 * \div, \pi, ^{..}, _{..}, \left( \right), $..$, \%,
	 * \text{..} dropped, spacing commands dropped. */
	function calcDeLatex(text) {
		var s = calcNormalizeText(text);
		if (s.indexOf('\\') === -1 && s.indexOf('$') === -1) return s;
		s = s.replace(/\\(?:dfrac|tfrac|frac)\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g,
			'(($1)/($2))');
		s = s.replace(/\\sqrt\s*\{([^{}]+)\}/g, 'sqrt($1)');
		s = s.replace(/\\sqrt\s*(\d+(?:\.\d+)?)/g, 'sqrt($1)');
		s = s.replace(/\^\s*\{([^{}]+)\}/g, '^($1)');
		s = s.replace(/_\s*\{[^{}]*\}/g, '');
		s = s.replace(/\\(?:left|right)\s*/g, '');
		s = s.replace(/\\times/g, '*').replace(/\\cdot/g, '*')
			.replace(/\\div/g, '/').replace(/\\pi/g, 'pi')
			.replace(/\\%/g, '%').replace(/\\pm/g, '+')
			.replace(/\\(?:le|ge|neq|approx|infty)\b/g, ' ')
			.replace(/\\text\s*\{[^{}]*\}/g, ' ')
			.replace(/\\(?:,|;|:|!|quad|qquad|displaystyle)\b/g, ' ')
			.replace(/\\[a-zA-Z]+/g, ' ');
		s = s.replace(/\$/g, ' ').replace(/[{}]/g, ' ');
		return s;
	}
	/* Word-problem quantity ledger: compose the arithmetic a
	 * multi-step problem actually describes (group product /
	 * rate x duration / equal share as the initial quantity,
	 * then ordered add/subtract events), instead of perceiving
	 * only explicit operator expressions. Conservative by
	 * construction: it fires only when an initial quantity and
	 * at least one operation are unambiguous AND every numeral
	 * in the problem is consumed exactly once — a partial
	 * reading (the old first-step answer) abstains. */
	function calcPerceiveWordProblem(query) {
		var raw = calcDeLatex(query);
		if (!/\b(how many|how much|remain|remaining|left|total|altogether|in all|now have|does .* have|did .* (sell|give|use)|per (box|group|bag|person|each)|each (box|group|bag|person) (get|have|receive))/i
			.test(raw)) return null;
		/* Word numerals -> plain digits for the ledger only. */
		var s = raw;
		var spans = calcWordNumeralSpans(s);
		for (var wi = spans.length - 1; wi >= 0; wi--) {
			s = s.slice(0, spans[wi].at) + spans[wi].value +
				s.slice(spans[wi].end);
		}
		var lower = s.toLowerCase();
		var numerals = calcNumeralsIn(s).map(calcNumeralValue)
			.filter(function (v) { return v !== null; });
		if (numerals.length < 2 || numerals.length > 8) return null;
		var consumed = [];
		function consume(v) { consumed.push(v); }
		var NUM = '(-?\\d[\\d,]*(?:\\.\\d+)?)';
		function numVal(t) { return parseFloat(String(t).replace(/,/g, '')); }
		var expr = null, value = null, scanFrom = 0;
		/* Rate x duration against a total, remainder asked. */
		var rate = lower.match(new RegExp(NUM +
			'\\s+[a-z]+\\s+(?:every|per)\\s+(?:day|hour|week|minute)' +
			'\\s+for\\s+' + NUM + '\\s+(?:days|hours|weeks|minutes)'));
		if (rate && /\b(remain|remaining|left)\b/.test(lower)) {
			var rest = lower.replace(rate[0], ' ');
			var total = rest.match(new RegExp(
				'(?:has|have|had|is|are|was|total of|contains?)\\s+' +
				NUM + '\\b')) || rest.match(new RegExp(NUM +
				'\\s+[a-z]+\\s+(?:in total|altogether)'));
			if (total) {
				var tv = numVal(total[1]), rv = numVal(rate[1]),
					dv = numVal(rate[2]);
				consume(tv); consume(rv); consume(dv);
				expr = tv + ' - ' + rv + ' * ' + dv;
				value = tv - rv * dv;
				scanFrom = lower.length;
			}
		}
		/* Equal share, optionally taking some of the shares. */
		if (expr === null) {
			var share = lower.match(new RegExp(NUM +
				'\\b[^.?!]*?\\b(?:equally|evenly)\\b[^.?!]*?' +
				'\\b(?:into|among|between)\\s+' + NUM + '\\b')) ||
				lower.match(new RegExp(NUM +
					'\\b[^.?!]*?\\b(?:shared|split|divided)\\b' +
					'[^.?!]*?\\b(?:among|between|into)\\s+' +
					NUM + '\\b'));
			if (share) {
				var sv = numVal(share[1]), kv = numVal(share[2]);
				if (kv === 0) return null;
				consume(sv); consume(kv);
				var afterShare = lower.slice(
					lower.indexOf(share[0]) + share[0].length);
				var take = afterShare.match(new RegExp(
					'\\b(?:sells?|sold|takes?|took|gives?|gave|uses?|used|keeps?|kept|buys?|bought)\\s+' +
					NUM + '\\s+(?:boxes|box|groups?|bags?|shares?|parts?|packets?|crates?)\\b'));
				if (take) {
					var tk = numVal(take[1]);
					consume(tk);
					expr = sv + ' / ' + kv + ' * ' + tk;
					value = sv / kv * tk;
				} else {
					expr = sv + ' / ' + kv;
					value = sv / kv;
				}
				scanFrom = lower.length;
			}
		}
		/* Group product / plain initial quantity + ordered deltas. */
		if (expr === null) {
			var initial = null, initialExpr = null;
			var group = lower.match(new RegExp(NUM +
				'\\s+(?:[a-z]+\\s+){0,2}?(?:with|of|containing)\\s+' +
				NUM + '\\b[^.?!]*?\\beach\\b')) ||
				lower.match(new RegExp(NUM +
					'\\s+(?:trays?|boxes|box|bags?|groups?|packs?|packets?|crates?|rows?|shelves|shelf|classes|teams?)\\s+of\\s+' +
					NUM + '\\b')) ||
				lower.match(new RegExp(NUM +
					'\\s+[a-z]+\\s+in\\s+each\\s+of\\s+(?:the\\s+)?' +
					NUM + '\\b'));
			if (group) {
				var g1 = numVal(group[1]), g2 = numVal(group[2]);
				consume(g1); consume(g2);
				initial = g1 * g2;
				initialExpr = g1 + ' * ' + g2;
				scanFrom = lower.indexOf(group[0]) + group[0].length;
			} else {
				var plain = lower.match(new RegExp(
					'\\b(?:has|have|had|starts? with|started with|there are|there were|makes?|made|bakes?|baked|owns?|holds?)\\s+' +
					NUM + '\\b'));
				if (!plain) return null;
				initial = numVal(plain[1]);
				initialExpr = String(initial);
				consume(initial);
				scanFrom = lower.indexOf(plain[0]) + plain[0].length;
			}
			var tail = lower.slice(scanFrom);
			var deltaRe = new RegExp(
				'\\b(gives? away|gave away|gives?|gave|loses?|lost|sells?|sold|spends?|spent|eats?|ate|removes?|removed|uses?|used|drops?|dropped|pays?|paid|throws? away|threw away|takes? away|took away|buys?|bought|gets?|got|receives?|received|finds?|found|bakes?|baked|makes?|made|cooks?|cooked|adds?|added|earns?|earned|gains?|gained|collects?|collected|picks?|picked)\\s+(?:another\\s+)?' +
				NUM + '\\b(\\s+more)?', 'g');
			var SUB = /away|los|lost|sell|sold|spen|eat|ate|remov|us|drop|pay|paid|throw|threw|takes? away|took away|gives?|gave/;
			var steps = [], dm, ops = 0;
			value = initial;
			while ((dm = deltaRe.exec(tail)) !== null) {
				var dv2 = numVal(dm[2]);
				var verb = dm[1];
				var isSub = SUB.test(verb) && !dm[3];
				/* "makes/bakes N" without "more" after the
				 * initial quantity is a new batch only when
				 * phrased as more/another; otherwise it is
				 * likely restating the initial quantity. */
				if (/^(makes?|made|bakes?|baked|cooks?|cooked)$/.test(verb) &&
						!dm[3] && !/\banother\b/.test(dm[0])) {
					continue;
				}
				consume(dv2); ops++;
				if (isSub) { value -= dv2; steps.push('- ' + dv2); }
				else { value += dv2; steps.push('+ ' + dv2); }
			}
			if (!group && !ops) return null;
			expr = initialExpr + (steps.length
				? ' ' + steps.join(' ') : '');
		}
		if (expr === null || value === null || !isFinite(value)) {
			return null;
		}
		/* Completeness: every numeral consumed exactly once. */
		var pool = numerals.slice();
		for (var ci = 0; ci < consumed.length; ci++) {
			var at = pool.findIndex(function (v) {
				return calcValuesMatch(v, consumed[ci]);
			});
			if (at === -1) return null;
			pool.splice(at, 1);
		}
		if (pool.length) return null;
		var text = calcFormatValue(value);
		return { source: expr, value: value, resultText: text,
			answerText: expr + ' = ' + text, kind: 'word-problem' };
	}
	/* Simple linear equation in one unknown (x + 5 = 12,
	 * 3x = 21, 2x + 4 = 10, x/3 = 4): structured-head
	 * perception the expression scanner cannot see. */
	function calcPerceiveEquation(query) {
		var s = calcDeLatex(query);
		if (!/\b(what is|find|solve|value of)\b/i.test(s) &&
				!/^\s*(?:solve\s+)?[0-9a-z]/i.test(s)) return null;
		var m = s.match(/([0-9a-zA-Z+\-*/(). ]+)=([0-9a-zA-Z+\-*/(). ]+)/);
		if (!m) return null;
		function side(text) {
			/* Strip prose lead-in ("If x + 5") — multi-letter
			 * words are never the unknown. */
			var t = text.trim().replace(/^(?:[A-Za-z]{2,}\s+)+/, '')
				.replace(/\s+/g, '');
			if (!t || /[^0-9a-zA-Z+\-*/().]/.test(t)) return null;
			/* Parenthesised side: only a bare (expr) unwrap. */
			if (/^\((.+)\)$/.test(t)) t = t.slice(1, -1);
			if (/[()]/.test(t)) return null;
			var terms = t.replace(/-/g, '+-').split('+')
				.filter(function (x) { return x !== ''; });
			var a = 0, b = 0, varName = null;
			for (var i = 0; i < terms.length; i++) {
				var term = terms[i];
				var vm2 = term.match(/^(-?\d+(?:\.\d+)?)?\*?([a-zA-Z])$/) ||
					term.match(/^(-?[a-zA-Z])\/(\d+(?:\.\d+)?)$/);
				if (vm2 && term.indexOf('/') !== -1) {
					varName = vm2[1].replace('-', '');
					a += (vm2[1][0] === '-' ? -1 : 1) /
						parseFloat(vm2[2]);
				} else if (vm2) {
					varName = vm2[2];
					a += vm2[1] == null || vm2[1] === ''
						? 1 : parseFloat(vm2[1]);
				} else if (/^-?\d+(?:\.\d+)?$/.test(term)) {
					b += parseFloat(term);
				} else return null;
			}
			return { a: a, b: b, varName: varName };
		}
		var lhs = side(m[1].replace(/^.*?(?=[0-9a-zA-Z(+-])/, ''));
		var rhs = side(m[2].replace(/[?.!,;].*$/, ''));
		if (!lhs || !rhs) return null;
		var varName = lhs.varName || rhs.varName;
		if (!varName || (lhs.varName && rhs.varName &&
				lhs.varName !== rhs.varName)) return null;
		var denom = lhs.a - rhs.a;
		if (denom === 0) return null;
		var value = (rhs.b - lhs.b) / denom;
		if (!isFinite(value)) return null;
		var text = calcFormatValue(value);
		return { source: m[0].trim(), value: value,
			resultText: text,
			answerText: varName + ' = ' + text, kind: 'equation' };
	}
	/* The trace that answers the question, as opposed to a
	 * subexpression/intermediate perceived along the way:
	 * structured traces (ledger/equation/unit/date/NL) first,
	 * else the expression after the last question cue, else
	 * the longest expression. MC exact-match, the calculator
	 * candidate, bare-answer replacement, the reasoning
	 * checkpoint and decline handling all use this one
	 * primary trace instead of calculations[0] / any-trace. */
	function calcPrimaryTrace(query, traces) {
		if (!traces || !traces.length) return null;
		var structured = traces.filter(function (t) {
			return t.kind && t.kind !== 'expression' &&
				typeof t.value === 'number' && isFinite(t.value);
		});
		if (structured.length) return structured[0];
		var q = calcDeLatex(query).replace(/\s+/g, '');
		var cue = Math.max(q.toLowerCase().lastIndexOf('whatis'),
			q.toLowerCase().lastIndexOf('howmany'),
			q.toLowerCase().lastIndexOf('howmuch'),
			q.toLowerCase().lastIndexOf('calculate'),
			q.toLowerCase().lastIndexOf('compute'),
			q.toLowerCase().lastIndexOf('find'));
		var best = null, bestScore = -Infinity;
		traces.forEach(function (t) {
			if (typeof t.value !== 'number' || !isFinite(t.value)) return;
			var src = String(t.source || '').replace(/\s+/g, '');
			var at = src ? q.indexOf(src) : -1;
			var score = src.length + (at > cue && cue !== -1 ? 1000 : 0);
			if (score > bestScore) { bestScore = score; best = t; }
		});
		return best || traces[0];
	}
	/* Values a choice actually asserts: a pure numeric
	 * expression choice (5/4, $\frac{5}{4}$, 1 1/2, $1,250,
	 * 30%, sqrt(9), 2^3, 408 widgets) asserts its evaluated
	 * value only — never its component numerals, which used
	 * to false-exact-match a stem value of 5 or 4. Prose
	 * choices keep numeral + expression perception. */
	function calcChoiceValues(text) {
		var t = calcDeLatex(text).trim()
			.replace(/^[£€$]\s*/, '').replace(/\.$/, '').trim();
		var mixed = t.match(/^(-?)(\d+)\s+(\d+)\/(\d+)$/);
		if (mixed) {
			var mv = (parseInt(mixed[2], 10) +
				parseInt(mixed[3], 10) / parseInt(mixed[4], 10)) *
				(mixed[1] === '-' ? -1 : 1);
			return isFinite(mv) ? [mv] : [];
		}
		var stripped = t.replace(/\s+[a-zA-Z][a-zA-Z ]*$/, '').trim();
		if (/^[-+0-9.,%+*/^()! ]+$/.test(stripped) &&
				/\d/.test(stripped) && !/\d\s+\d/.test(stripped)) {
			try {
				var v = calcEvaluate(stripped);
				if (isFinite(v)) return [v];
			} catch (e) { /* fall through to numerals */ }
		}
		if (/^(?:sqrt|cbrt|ln|log|exp|abs|floor|ceil|round)\s*\(/i
				.test(stripped)) {
			try {
				var fv = calcEvaluate(stripped);
				if (isFinite(fv)) return [fv];
			} catch (e) { /* fall through */ }
		}
		var values = calcNumeralsIn(t).map(calcNumeralValue)
			.filter(function (x) { return x !== null; });
		calcPerceive(t).forEach(function (tr) {
			if (typeof tr.value === 'number' && isFinite(tr.value) &&
					!values.some(function (x) {
						return calcValuesMatch(x, tr.value);
					})) values.push(tr.value);
		});
		return values;
	}
	function calcPerceive(query) {
		query = calcDeLatex(
			truncateSafe(query, 8192));
		var traces = [];
		var masked = calcMaskNonArithmetic(query);
		var unit = calcPerceiveUnitConversion(query);
		if (unit) { unit.kind = 'unit'; traces.push(unit); }
		var dates = calcPerceiveDateDiff(query);
		if (dates) { dates.kind = 'date'; traces.push(dates); }
		/* Structured perception before NL/expression scanning:
		 * a word-problem ledger or linear equation is the
		 * question's actual arithmetic; NL templates and bare
		 * subexpressions are partial readings of it. */
		var ledgerTrace = calcPerceiveWordProblem(query);
		if (ledgerTrace) traces.push(ledgerTrace);
		var equationTrace = ledgerTrace ? null
			: calcPerceiveEquation(query);
		if (equationTrace) traces.push(equationTrace);
		if (!unit && calcLooksLikeMath(query)) {
			try {
				var ans = ToolsEngine.nlAsk(calcWordsToDigits(masked).trim());
				if (ans && ans.answer) {
					var answerText = String(ans.answer);
					var identity = answerText.match(
						/^(-?[\d.]+)\s+(\S+)\s*=\s*\1\s+\2$/);
					var lhsText = answerText.split('=')[0].trim();
					if (!identity && lhsText &&
						!/^[+*/^%]/.test(lhsText)) {
						if (ans.plot) {
							answerText += ' (plot rendering is not part of ' +
								'calculator grounding)';
						}
						var eqAt = answerText.lastIndexOf('=');
						var value = calcTraceValue(answerText);
						var resultText = eqAt >= 0
							? answerText.slice(eqAt + 1).trim() : answerText;
						/* Keep integer results exact in text too. */
						if (value !== null && Number.isInteger(value) &&
							/^-?\d+$/.test(resultText) &&
							resultText !== String(value)) {
							resultText = String(value);
							answerText = answerText.slice(0, eqAt + 1) +
								' ' + resultText;
						}
						traces.push({
							source: String(query).trim(),
							resultText: resultText,
							answerText: answerText,
							value: value, kind: 'nl',
						});
					}
				}
			} catch (e) { /* unmatched NL: expressions below may hit */ }
		}
		var candidates = calcExpressionCandidates(
			calcWordsToDigits(masked));
		candidates.forEach(function (cand) {
			if (traces.length >= 8) return;
			try {
				var v = calcEvaluate(cand);
				if (!isFinite(v)) return;
				var compact = cand.replace(/\s+/g, '');
				var dup = traces.some(function (t) {
					var lhs = String(t.answerText || '')
						.split('=')[0].replace(/\s+/g, '');
					return lhs === compact ||
						String(t.source || '').replace(/\s+/g, '') ===
							compact;
				});
				if (dup) return;
				var text = calcFormatValue(v);
				traces.push({
					source: cand, value: v, resultText: text,
					answerText: cand + ' = ' + text,
					kind: 'expression',
				});
			} catch (e) { /* uncomputable: gate fails closed below */ }
		});
		return traces.slice(0, 8);
	}
	function calcHasUncomputable(query) {
		return calcExpressionCandidates(query).some(function (cand) {
			try { return !isFinite(calcEvaluate(cand)); }
			catch (e) { return true; }
		});
	}
	/* Verify step claims ("17 * 24 = 400", "sqrt(16) = 5",
	 * "1/2 = 50%") in a draft. Linear-time: each '=' looks
	 * back at most 256 chars and ahead at most 128, the number
	 * of claims/corrections examined is capped, and restated-
	 * answer replacement is windowed — a 140k-char draft full
	 * of '=' cannot force quadratic rescans. */
	function calcVerifyStepClaims(draft) {
		var original = String(draft == null ? '' : draft);
		var scan = calcNormalizeText(original);
		var text = original, corrected = [], verifiedValues = [],
			flagged = [];
		var searchFrom = 0, examined = 0;
		while (examined < 512 && corrected.length < 32) {
			var eq = scan.indexOf('=', searchFrom);
			if (eq === -1) break;
			examined++;
			searchFrom = eq + 1;
			var windowStart = Math.max(0, eq - 256);
			var before = scan.slice(windowStart, eq);
			var run = before.match(/[0-9A-Za-z_+\-*/^%().,! ×÷−]+$/);
			if (!run) continue;
			var expr = run[0].trim().replace(/^[.,!]+/, '').trim();
			/* A step claim may sit in any sentence, not just the
			 * first ("Blue. The total is 17 * 6 = 999 widgets."):
			 * cut the run at the last sentence boundary before
			 * the '=' so prior-sentence prose cannot poison the
			 * expression. Decimals (digit.digit, no space) and
			 * the claim's own sentence are preserved. */
			var boundary = Math.max(expr.lastIndexOf('. '),
				expr.lastIndexOf('! '), expr.lastIndexOf('? '),
				expr.lastIndexOf('; '), expr.lastIndexOf('\n'));
			if (boundary >= 0) {
				expr = expr.slice(boundary +
					(expr[boundary] === '\n' ? 1 : 2)).trim()
					.replace(/^[.,!;:]+/, '').trim();
			}
			/* Strip prose words before the expression
			 * ("the answer sqrt(16)", "compute 17*24"). */
			var strip;
			while ((strip = expr.match(
				/^([A-Za-z]+)[.,:;]?\s+(.+)$/)) &&
				CALC_FUNCTIONS.indexOf(strip[1].toLowerCase()) === -1 &&
				['pi', 'tau', 'phi', 'e'].indexOf(
					strip[1].toLowerCase()) === -1) {
				expr = strip[2].trim();
			}
			var fnAt = expr.search(CALC_FN_RE);
			if (fnAt > 0 && !/[+\-*/^%×÷−(]/.test(expr.slice(0, fnAt))) {
				expr = expr.slice(fnAt).trim();
			}
			var after = scan.slice(eq + 1, eq + 129);
			var lead = after.length - after.replace(/^\s+/, '').length;
			var rhs = after.slice(lead);
			var numMatch = rhs.match(
				/^[+-]?(?:0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|(?:\d[\d,]*(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)%?/);
			var numTok = null;
			if (numMatch) {
				numTok = numMatch[0].replace(/[.,]+(%?)$/, '$1');
			} else if (/^[A-Za-z]/.test(rhs)) {
				var wordNums = calcNumeralsIn(rhs);
				if (wordNums.length &&
					rhs.toLowerCase().indexOf(
						wordNums[0].toLowerCase()) === 0) {
					numTok = wordNums[0];
				}
			}
			if (!numTok) continue;
			var hasFn = fnAt !== -1;
			if ((expr.length < 3 && !hasFn) ||
				(!/[+\-*/^%!×÷−]/.test(expr) && !hasFn)) continue;
			/* A date/phone/version on the left is not a claim. */
			if (/\d{4}-\d|\d{3}-\d{3}-\d{4}|\d+\.\d+\.\d+/.test(expr) &&
				calcMaskNonArithmetic(expr).trim() === '') continue;
			var claimed = calcNumeralValue(numTok);
			if (claimed === null) continue;
			var computed = null, computeFailed = false;
			try {
				computed = calcEvaluate(expr);
				if (!isFinite(computed)) computeFailed = true;
			} catch (e) { computeFailed = true; }
			if (computeFailed) {
				/* Prose-joined claim ("Pi is 3.14 and 2 * 3 = 7"):
				 * retry the longest suffix that is a standalone
				 * arithmetic expression before giving up. */
				var parts = expr.split(/\s+/);
				for (var pi = 1; pi < parts.length; pi++) {
					var cand = parts.slice(pi).join(' ')
						.replace(/^[.,;:]+/, '')
						.replace(/[,;]+$/, '');
					if (!/^[0-9(]/.test(cand) &&
							!CALC_FN_RE.test(cand)) continue;
					if (!/[+\-*/^%!×÷−]/.test(cand) &&
							!CALC_FN_RE.test(cand)) continue;
					try {
						var candValue = calcEvaluate(cand);
						if (isFinite(candValue)) {
							expr = cand; computed = candValue;
							computeFailed = false; break;
						}
					} catch (e2) { /* try a shorter suffix */ }
				}
			}
			if (computeFailed) {
				/* Function/pure-numeric claims that cannot be
				 * computed are flagged, never silently kept. */
				if (hasFn || /^[0-9+\-*/^%().,! ×÷−]+$/.test(expr)) {
					flagged.push(expr + ' = ' + numTok);
				}
				continue;
			}
			if (calcValuesMatch(computed, claimed)) {
				verifiedValues.push(computed);
				continue;
			}
			var fixed = calcFormatValue(computed);
			var numStart = eq + 1 + lead;
			text = text.slice(0, numStart) + fixed +
				text.slice(numStart + numTok.length);
			scan = scan.slice(0, numStart) + fixed +
				scan.slice(numStart + numTok.length);
			corrected.push([expr + ' = ' + numTok, expr + ' = ' + fixed]);
			verifiedValues.push(computed);
			/* Same wrong numeral restated as the answer gets
			 * the same correction, within a bounded window. */
			var restStart = numStart + fixed.length;
			var segment = scan.slice(restStart, restStart + 512);
			var restated = new RegExp(
				'(answer is|equals|=)\\s*' +
				numTok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
				'(?![0-9A-Za-z_%]|\.[0-9])', 'g');
			var fixedSegment = segment.replace(restated, '$1 ' + fixed);
			if (fixedSegment !== segment) {
				text = text.slice(0, restStart) + fixedSegment +
					text.slice(restStart + segment.length);
				scan = scan.slice(0, restStart) + fixedSegment +
					scan.slice(restStart + segment.length);
			}
			searchFrom = numStart + fixed.length;
		}
		return { text: text, corrected: corrected,
			verifiedValues: verifiedValues, flagged: flagged };
	}
	/** The verification gate (mirrors calc_grounding.rs
	 * ground_answer): step claims corrected in place, bare numeric
	 * answers replaced by the calculator result, uncomputable
	 * expressions fail closed, prose numerals traced/counted but
	 * not rewritten (knowledge-pack numerals are legitimate).
	 * Only calculator results count as verified numerals —
	 * numerals copied from the query do not. */
	function calcGroundAnswer(query, draft, enabled) {
		var report = {
			enabled: enabled !== false, calculations: [],
			verifiedNumerals: 0, corrected: [], hedged: [], untraced: [],
			protectedValues: [],
		};
		if (!report.enabled) return { text: String(draft), report: report };
		report.calculations = calcPerceive(query);
		report.protectedValues = report.calculations.map(function (t) {
			return t.resultText;
		});
		var stepped = calcVerifyStepClaims(draft);
		var text = stepped.text;
		report.corrected = stepped.corrected;
		(stepped.flagged || []).forEach(function (claim) {
			report.hedged.push(claim);
		});
		var traced = [];
		report.calculations.forEach(function (t) {
			if (typeof t.value === 'number' && isFinite(t.value)) {
				traced.push(t.value);
			}
			calcNumeralsIn(t.resultText).forEach(function (n) {
				var v = calcNumeralValue(n);
				if (v !== null) traced.push(v);
			});
		});
		(stepped.verifiedValues || []).forEach(function (v) {
			traced.push(v);
		});
		/* Bare-answer check, strict: the whole draft must be
		 * one numeral (digit/word/fullwidth/hex/scientific/
		 * percent) or one exact expression. "4 999", "1/999"
		 * and "4%" are judged by their actual value, never by
		 * a leading-numeral prefix. */
		var bare = calcNormalizeText(text).trim()
			.replace(/^answer(?:\s+is)?[:\s]+/i, '')
			.replace(/\.+$/, '').trim();
		var bareValue = null, bareNumericLike = false;
		if (bare && bare.length <= 512) {
			var bareNums = calcNumeralsIn(bare);
			if (bareNums.length === 1 &&
				bareNums[0].toLowerCase() === bare.toLowerCase()) {
				bareValue = calcNumeralValue(bare);
				bareNumericLike = bareValue !== null;
			} else if (/^[-+0-9A-Za-z.,%+*/^()! ×÷−-]+$/.test(bare) &&
				/[0-9]/.test(bare) && !/\d\s+\d/.test(bare) &&
				!/[A-Za-z]/.test(bare.replace(
					/0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|\d(?:\.\d*)?[eE][+-]?\d+/g,
					''))) {
				bareNumericLike = true;
				try {
					var bv = calcEvaluate(bare);
					bareValue = isFinite(bv) ? bv : null;
				} catch (e) { bareValue = null; }
			} else if (/^[-+0-9.,%+*/^()! ×÷−\s-]+$/.test(bare) &&
				/[0-9]/.test(bare)) {
				bareNumericLike = true;
			}
		}
		if (bareNumericLike && calcLooksLikeMath(query)) {
			var first = calcPrimaryTrace(query,
				report.calculations);
			if (first && typeof first.value === 'number' &&
				isFinite(first.value) &&
				(bareValue === null ||
					!calcValuesMatch(first.value, bareValue))) {
				report.corrected.push([text.trim(), first.resultText]);
				text = first.resultText;
			} else if (!first && calcHasUncomputable(query)) {
				report.hedged.push(text.trim());
				text = "I can't compute that exactly — the expression is " +
					'undefined or outside exact calculation (for example, ' +
					'division by zero or a domain error).';
			}
		}
		calcNumeralsIn(text).forEach(function (tok) {
			var v = calcNumeralValue(tok);
			if (v !== null && traced.some(function (t) {
				return calcValuesMatch(t, v);
			})) report.verifiedNumerals++;
			else if (report.untraced.length < 256) {
				report.untraced.push(tok);
			}
		});
		return { text: text, report: report };
	}
	function calcGroundingStatus(report) {
		if (!report || !report.enabled) return 'calculator-grounding=off';
		return 'calculator-grounding=on calculations=' +
			report.calculations.length + ' verified_numerals=' +
			report.verifiedNumerals + ' corrected=' +
			report.corrected.length + ' hedged=' + report.hedged.length;
	}
	function calcLatentValue(report) {
		var traces = (report && report.calculations) || [];
		for (var i = 0; i < traces.length; i++) {
			var v = traces[i].value;
			if (typeof v === 'number' && isFinite(v)) {
				return Math.max(-1, Math.min(1, v / (1 + Math.abs(v))));
			}
		}
		return null;
	}
	var CalculatorGrounding = {
		perceive: calcPerceive,
		groundAnswer: calcGroundAnswer,
		numeralsIn: calcNumeralsIn,
		looksLikeMath: calcLooksLikeMath,
		hasUncomputable: calcHasUncomputable,
		statusLine: calcGroundingStatus,
		latentValue: calcLatentValue,
		primaryTrace: calcPrimaryTrace,
		choiceValues: calcChoiceValues,
		deLatex: calcDeLatex,
		verifyStepClaims: calcVerifyStepClaims,
		parseMcQuestion: parseMcQuestion,
		engines: {
			CalcEngine: CalcEngine, ToolsEngine: ToolsEngine,
			DiffEngine: DiffEngine,
		},
	};

	/* --------------------------------- Titans / ESN+RLS / hypernetwork */
	/* pseudo_brain.rs + gpu_pseudo.rs CPU refs. DIM=32, RESERVOIR=64,
	 * TITANS_HIDDEN=64, TASK_DIM=16. Titans write upgraded 2026-12-25
	 * (Stanley: full Chimera+TITANs): full MLP gradient (w1 AND w2 +
	 * biases), momentum surprise + forgetting + surprise gate,
	 * persistent memory tokens. Initial read is unchanged from the
	 * Rust-parity port (biases zero-init); the write trajectory is
	 * deliberately no longer w2-only. */

	/* Security guard: every latent entering Titans/Chimera is
	 * DIM-wide, finite and bounded. NaN/Infinity/short inputs
	 * are sanitized (padded/clamped), never allowed to poison
	 * the memory weights. */
	function chimeraSanitizeVec(v, limit) {
		var out = new Float32Array(DIM);
		var lim = limit == null ? 4 : limit;
		if (!v || typeof v.length !== 'number') return out;
		var n = Math.min(DIM, v.length);
		for (var i = 0; i < n; i++) {
			var x = Number(v[i]);
			out[i] = isFinite(x) ? Math.max(-lim, Math.min(lim, x)) : 0;
		}
		return out;
	}
	function chimeraSanitizeLr(lr, dflt) {
		var n = lr == null ? dflt : Number(lr);
		if (!isFinite(n)) return 0;
		return Math.max(0, Math.min(2, n));
	}
	function chimeraCacheStale(cache, x) {
		if (!cache || !cache.x) return true;
		var v = chimeraSanitizeVec(x);
		if (cache.x.length !== DIM) return true;
		for (var i = 0; i < DIM; i++) {
			if (cache.x[i] !== v[i]) return true;
		}
		return false;
	}
	function TitansMemory() {
		this.w1 = new Float32Array(64 * DIM);
		this.w2 = new Float32Array(DIM * 64);
		for (var i = 0; i < 64 * DIM; i++) this.w1[i] = denseInit(i, 0.35);
		for (var j = 0; j < DIM * 64; j++) this.w2[j] = denseInit(j + 7919, 0.35);
		this.b1 = new Float32Array(64);
		this.b2 = new Float32Array(DIM);
		/* Persistent memory tokens (Titans paper): learned task-level
		 * vectors, attention-weighted toward written targets. */
		this.persistent = new Float32Array(4 * DIM);
		for (var p = 0; p < 4 * DIM; p++) this.persistent[p] = denseInit(p + 104729, 0.2);
		this.momentum = new Float32Array(4096); // w1 half + w2 half
		this.momentumB = new Float32Array(64 + DIM);
		this.surpriseEma = 0;
		this.lastSurprise = 0;
		this.updates = 0; this.skipped = 0;
	}
	TitansMemory.prototype.preHidden = function (x) {
		x = chimeraSanitizeVec(x);
		var z = new Float32Array(64);
		for (var j = 0; j < 64; j++) {
			var s = this.b1[j];
			for (var i = 0; i < DIM; i++) s += this.w1[j * DIM + i] * x[i];
			z[j] = s;
		}
		return z;
	};
	TitansMemory.prototype.hidden = function (x) {
		var z = this.preHidden(x);
		var h = new Float32Array(64);
		for (var j = 0; j < 64; j++) h[j] = z[j] * sigmoid(z[j]); // SiLU
		return h;
	};
	TitansMemory.prototype.read = function (x) {
		var h = this.hidden(x);
		var y = new Float32Array(DIM);
		for (var i = 0; i < DIM; i++) {
			var s = this.b2[i];
			for (var j = 0; j < 64; j++) s += this.w2[i * 64 + j] * h[j];
			y[i] = s;
		}
		return y;
	};
	/** Mean of persistent memory tokens (MAC context / MAG gate). */
	TitansMemory.prototype.persistentMean = function () {
		var out = new Float32Array(DIM);
		for (var t = 0; t < 4; t++) {
			for (var i = 0; i < DIM; i++) out[i] += this.persistent[t * DIM + i] / 4;
		}
		return out;
	};
	/** Surprise-gated associative write: gradient of MSE(read(x),
	 * target) wrt ALL memory parameters (w1, w2, b1, b2), momentum
	 * surprise S = eta*S - theta*grad, forgetting (1-alpha), plus
	 * attention-weighted persistent-token update. Returns MSE. */
	TitansMemory.prototype.write = function (x, target, gate) {
		x = chimeraSanitizeVec(x);
		target = chimeraSanitizeVec(target);
		gate = isFinite(Number(gate)) ? Number(gate) : 0;
		var z = this.preHidden(x);
		var h = new Float32Array(64);
		for (var j0 = 0; j0 < 64; j0++) h[j0] = z[j0] * sigmoid(z[j0]);
		var y = new Float32Array(DIM);
		var surprise = 0;
		for (var i0 = 0; i0 < DIM; i0++) {
			var s0 = this.b2[i0];
			for (var c0 = 0; c0 < 64; c0++) s0 += this.w2[i0 * 64 + c0] * h[c0];
			y[i0] = s0;
			surprise += (y[i0] - target[i0]) * (y[i0] - target[i0]);
		}
		surprise /= DIM;
		this.lastSurprise = surprise;
		this.surpriseEma = this.updates + this.skipped === 0
			? surprise : 0.95 * this.surpriseEma + 0.05 * surprise;
		if (surprise < gate) { this.skipped++; return surprise; }
		var eta = 0.9, theta = 0.05, alpha = 0.001;
		var err = new Float32Array(DIM);
		for (var i = 0; i < DIM; i++) err[i] = (y[i] - target[i]) / DIM;
		/* dh/dz before w2 moves (gradient at current parameters). */
		var dz = new Float32Array(64);
		for (var j = 0; j < 64; j++) {
			var dh = 0;
			for (var r = 0; r < DIM; r++) dh += this.w2[r * 64 + j] * err[r];
			var sig = sigmoid(z[j]);
			dz[j] = dh * (sig + z[j] * sig * (1 - sig)); // SiLU'
		}
		for (var r2 = 0; r2 < DIM; r2++) {
			for (var c = 0; c < 64; c++) {
				var idx = r2 * 64 + c;
				this.momentum[2048 + idx] =
					eta * this.momentum[2048 + idx] - theta * err[r2] * h[c];
				this.w2[idx] = (1 - alpha) * this.w2[idx] + this.momentum[2048 + idx];
			}
			this.momentumB[64 + r2] = eta * this.momentumB[64 + r2] - theta * err[r2];
			this.b2[r2] = (1 - alpha) * this.b2[r2] + this.momentumB[64 + r2];
		}
		for (var j2 = 0; j2 < 64; j2++) {
			for (var i2 = 0; i2 < DIM; i2++) {
				var idx2 = j2 * DIM + i2;
				this.momentum[idx2] =
					eta * this.momentum[idx2] - theta * dz[j2] * x[i2];
				this.w1[idx2] = (1 - alpha) * this.w1[idx2] + this.momentum[idx2];
			}
			this.momentumB[j2] = eta * this.momentumB[j2] - theta * dz[j2];
			this.b1[j2] = (1 - alpha) * this.b1[j2] + this.momentumB[j2];
		}
		/* Persistent tokens: softmax attention over token·x, EMA
		 * toward the written target (slow, task-level memory). */
		var scores = [], maxScore = -Infinity;
		for (var t = 0; t < 4; t++) {
			var dot = 0;
			for (var d = 0; d < DIM; d++) dot += this.persistent[t * DIM + d] * x[d];
			scores.push(dot / Math.sqrt(DIM));
			if (scores[t] > maxScore) maxScore = scores[t];
		}
		var denom = 0;
		for (var t2 = 0; t2 < 4; t2++) { scores[t2] = Math.exp(scores[t2] - maxScore); denom += scores[t2]; }
		for (var t3 = 0; t3 < 4; t3++) {
			var wgt = scores[t3] / Math.max(denom, 1e-12);
			for (var d2 = 0; d2 < DIM; d2++) {
				var pi = t3 * DIM + d2;
				this.persistent[pi] += 0.02 * wgt * (target[d2] - this.persistent[pi]);
			}
		}
		/* Poison guard: weights/momentum stay finite/bounded
		 * whatever state they were loaded or trained into. */
		[this.w1, this.w2, this.b1, this.b2, this.persistent,
			this.momentum, this.momentumB].forEach(function (a) {
			chimeraClamp(a, 100);
		});
		if (!isFinite(this.surpriseEma)) this.surpriseEma = surprise;
		if (!isFinite(this.lastSurprise)) this.lastSurprise = surprise;
		this.updates++;
		return surprise;
	};

	/* ------------------------------------------------ Chimera layer */
	/* Composed Chimera layer (Stanley, 2026-12-25: full Chimera+
	 * TITANs in the plugin). Eight parallel branches over the
	 * DIM=32 brain latent stream, gated-softmax mixed:
	 *   LIV (liquid B/C/x-style projections + input-varying decay,
	 *   applied first like KeimKern's per-layer LIV conv),
	 *   State Matrix, Gated DeltaNet, ROSA (sign-suffix pattern
	 *   codes), SuLoRA (routed subspace experts, trained online),
	 *   TTT-E2E hidden state (test-time-training inner loop on
	 *   fast-weight matrix), JEPA latent predictor (EMA target +
	 *   SIGReg-lite), Titans (shared Brain TitansMemory; MAC/MAG/
	 *   MAL modes).
	 * No Seed AI weights and no GGUF: every projection is a
	 * deterministic closed-form init (denseInit) offset by a hash
	 * of the site knowledge pack / config, then trained in-browser
	 * online (Brain.process) and from verified traces
	 * (TeacherDistiller). The reason.js/ml.js mixer ports remain
	 * the Rust-parity reference implementations (FD-checked,
	 * library-only); this core layer is the production path and
	 * runs on every answer via Brain.process. */

	var CHIMERA_BRANCHES = ['liv', 'stateMatrix', 'gatedDelta', 'rosa',
		'sulora', 'ttt', 'jepa', 'titans'];
	function normalizeChimeraMode(mode) {
		mode = String(mode || 'mal').toLowerCase();
		return mode === 'mac' || mode === 'mag' || mode === 'mal' ? mode : 'mal';
	}
	function chimeraInit(rows, cols, salt, scale, offset) {
		var w = new Float32Array(rows * cols);
		/* denseInit RMS ~= 0.5*scale; x2.5 lands branch outputs at
		 * brain-latent scale. Deterministic closed-form init only. */
		for (var i = 0; i < w.length; i++) {
			w[i] = denseInit(i + salt + (offset || 0), scale * 2.5);
		}
		return w;
	}
	function chimeraMatVec(w, rows, cols, x, bias) {
		var out = new Float32Array(rows);
		for (var r = 0; r < rows; r++) {
			var s = bias ? bias[r] : 0;
			for (var c = 0; c < cols; c++) s += w[r * cols + c] * x[c];
			out[r] = s;
		}
		return out;
	}
	function chimeraTanh(v) {
		var out = new Float32Array(v.length);
		for (var i = 0; i < v.length; i++) out[i] = Math.tanh(v[i]);
		return out;
	}
	function chimeraNorm(v) {
		var s = 0;
		for (var i = 0; i < v.length; i++) s += v[i] * v[i];
		return Math.sqrt(s);
	}
	function chimeraClamp(a, limit) {
		for (var i = 0; i < a.length; i++) {
			if (!isFinite(a[i])) a[i] = 0;
			else if (a[i] > limit) a[i] = limit;
			else if (a[i] < -limit) a[i] = -limit;
		}
	}
	function chimeraMse(a, b) {
		var s = 0;
		for (var i = 0; i < DIM; i++) s += (a[i] - b[i]) * (a[i] - b[i]);
		return s / DIM;
	}
	/* Gradient step for a tanh readout: out=tanh(W·feat+bias). */
	function chimeraTrainReadout(w, bias, feat, out, target, lr) {
		target = chimeraSanitizeVec(target);
		lr = chimeraSanitizeLr(lr, 0);
		var err = chimeraMse(out, target);
		for (var r = 0; r < DIM; r++) {
			var dpre = (out[r] - target[r]) * (1 - out[r] * out[r]) / DIM;
			for (var c = 0; c < feat.length; c++) w[r * feat.length + c] -= lr * dpre * feat[c];
			if (bias) bias[r] -= lr * dpre;
		}
		chimeraClamp(w, 4);
		if (bias) chimeraClamp(bias, 16);
		return isFinite(err) ? err : 0;
	}

	/* LIV: liquid input-varying recurrence. Drive = A·x + D·h + b
	 * (input/state projections), decay rate softplus(B·x + C·h)
	 * (input-varying time constants), CfC-style exponential decay
	 * toward tanh(drive). Trainable in-browser (BPTT-1). */
	function LivBranch(offset) {
		this.inW = chimeraInit(DIM, DIM, 200001, 0.24, offset);
		this.recW = chimeraInit(DIM, DIM, 300001, 0.16, offset);
		this.tauInW = chimeraInit(DIM, DIM, 400001, 0.1, offset);
		this.tauRecW = chimeraInit(DIM, DIM, 500001, 0.1, offset);
		this.bias = new Float32Array(DIM);
		this.tauBias = new Float32Array(DIM);
		this.state = new Float32Array(DIM);
		this.scalars = new Float32Array(4); // steps, lastErr, -, -
		this._cache = null;
	}
	LivBranch.prototype.step = function (x, dt) {
		x = chimeraSanitizeVec(x);
		dt = dt == null || !isFinite(Number(dt)) ? 1.0
			: Math.max(0.001, Math.min(10, Number(dt)));
		var driveIn = chimeraMatVec(this.inW, DIM, DIM, x, this.bias);
		var driveRec = chimeraMatVec(this.recW, DIM, DIM, this.state, null);
		var tauIn = chimeraMatVec(this.tauInW, DIM, DIM, x, this.tauBias);
		var tauRec = chimeraMatVec(this.tauRecW, DIM, DIM, this.state, null);
		var hPrev = Float32Array.from(this.state);
		var decay = new Float32Array(DIM), cand = new Float32Array(DIM);
		var tauDrive = new Float32Array(DIM);
		for (var i = 0; i < DIM; i++) {
			tauDrive[i] = tauIn[i] + tauRec[i];
			var rate = Math.log1p(Math.exp(-Math.abs(tauDrive[i]))) +
				Math.max(tauDrive[i], 0); // softplus
			decay[i] = Math.exp(-dt * (0.05 + 0.5 * rate));
			cand[i] = Math.tanh(driveIn[i] + driveRec[i]);
			this.state[i] = decay[i] * hPrev[i] + (1 - decay[i]) * cand[i];
		}
		this._cache = { x: Float32Array.from(x), hPrev: hPrev, decay: decay,
			cand: cand, tauDrive: tauDrive, dt: dt,
			out: Float32Array.from(this.state) };
		this.scalars[0]++;
		return Float32Array.from(this.state);
	};
	LivBranch.prototype.train = function (x, target, lr) {
		target = chimeraSanitizeVec(target);
		lr = chimeraSanitizeLr(lr, 0) * 4;
		if (chimeraCacheStale(this._cache, x)) this.step(x);
		var c = this._cache, err = chimeraMse(c.out, target);
		for (var i = 0; i < DIM; i++) {
			var dh = (c.out[i] - target[i]) / DIM;
			var ddrive = dh * (1 - c.decay[i]) * (1 - c.cand[i] * c.cand[i]);
			var ddecay = dh * (c.hPrev[i] - c.cand[i]);
			var dtau = ddecay * (-c.dt * c.decay[i]) * 0.5 * sigmoid(c.tauDrive[i]);
			for (var j = 0; j < DIM; j++) {
				this.inW[i * DIM + j] -= lr * ddrive * c.x[j];
				this.recW[i * DIM + j] -= lr * ddrive * c.hPrev[j];
				this.tauInW[i * DIM + j] -= lr * dtau * c.x[j];
				this.tauRecW[i * DIM + j] -= lr * dtau * c.hPrev[j];
			}
			this.bias[i] -= lr * ddrive;
			this.tauBias[i] -= lr * dtau;
		}
		[this.inW, this.recW, this.tauInW, this.tauRecW].forEach(function (w) {
			chimeraClamp(w, 4);
		});
		this.scalars[1] = err;
		return err;
	};
	LivBranch.prototype.reset = function () { this.state.fill(0); this._cache = null; };
	LivBranch.prototype.arrays = function () {
		return [this.inW, this.recW, this.tauInW, this.tauRecW, this.bias,
			this.tauBias, this.state, this.scalars];
	};

	/* State Matrix: S = rowRet∘colRet∘S + writeGate·v·kᵀ, read S·q,
	 * tanh readout + skip (state_matrix.rs mechanism at DIM=32,
	 * persistent state across answers). */
	function StateMatrixBranch(offset) {
		var s1 = 1.0 / Math.sqrt(DIM), s2 = 0.5 / Math.sqrt(DIM);
		this.keyW = chimeraInit(DIM, DIM, 600001, s1, offset);
		this.valueW = chimeraInit(DIM, DIM, 700001, s1, offset);
		this.queryW = chimeraInit(DIM, DIM, 800001, s1, offset);
		this.rowW = chimeraInit(DIM, DIM, 900001, s2, offset);
		this.colW = chimeraInit(DIM, DIM, 1000001, s2, offset);
		this.writeW = chimeraInit(1, DIM, 1100001, s2, offset);
		this.readoutW = chimeraInit(DIM, DIM, 1200001, s1, offset);
		this.skipW = chimeraInit(DIM, DIM, 1300001, s2, offset);
		this.rowBias = new Float32Array(DIM).fill(1.5);
		this.colBias = new Float32Array(DIM).fill(1.5);
		this.readoutBias = new Float32Array(DIM);
		this.initialState = chimeraInit(DIM, DIM, 1400001, 0.04, offset);
		this.state = Float32Array.from(this.initialState);
		this.scalars = new Float32Array(4); this.scalars[2] = -1.0; // writeBias
		this._cache = null;
	}
	StateMatrixBranch.prototype.step = function (x) {
		x = chimeraSanitizeVec(x);
		var k = chimeraTanh(chimeraMatVec(this.keyW, DIM, DIM, x, null));
		var v = chimeraTanh(chimeraMatVec(this.valueW, DIM, DIM, x, null));
		var q = chimeraTanh(chimeraMatVec(this.queryW, DIM, DIM, x, null));
		var rowRaw = chimeraMatVec(this.rowW, DIM, DIM, x, this.rowBias);
		var colRaw = chimeraMatVec(this.colW, DIM, DIM, x, this.colBias);
		var writeLogit = this.scalars[2];
		for (var i = 0; i < DIM; i++) writeLogit += this.writeW[i] * x[i];
		var writeGate = sigmoid(writeLogit);
		var next = new Float32Array(DIM * DIM);
		for (var r = 0; r < DIM; r++) {
			var rowRet = sigmoid(rowRaw[r]);
			for (var c = 0; c < DIM; c++) {
				next[r * DIM + c] = rowRet * sigmoid(colRaw[c]) *
					this.state[r * DIM + c] + writeGate * v[r] * k[c];
			}
		}
		this.state = next;
		var read = chimeraMatVec(this.state, DIM, DIM, q, null);
		var pre = chimeraMatVec(this.readoutW, DIM, DIM, read, this.readoutBias);
		var skip = chimeraMatVec(this.skipW, DIM, DIM, x, null);
		var out = new Float32Array(DIM);
		for (var o = 0; o < DIM; o++) out[o] = Math.tanh(pre[o] + skip[o]);
		this._cache = { x: Float32Array.from(x), read: read, out: out };
		this.scalars[0]++;
		return out;
	};
	StateMatrixBranch.prototype.train = function (x, target, lr) {
		target = chimeraSanitizeVec(target);
		lr = chimeraSanitizeLr(lr, 0);
		if (chimeraCacheStale(this._cache, x)) this.step(x);
		var c = this._cache;
		var err = chimeraTrainReadout(this.readoutW, this.readoutBias,
			c.read, c.out, target, lr);
		/* Skip path gradient (same dpre, feature = x). */
		for (var r = 0; r < DIM; r++) {
			var dpre = (c.out[r] - target[r]) * (1 - c.out[r] * c.out[r]) / DIM;
			for (var j = 0; j < DIM; j++) this.skipW[r * DIM + j] -= lr * dpre * c.x[j];
		}
		chimeraClamp(this.skipW, 4);
		this.scalars[1] = err;
		return err;
	};
	StateMatrixBranch.prototype.reset = function () {
		this.state.set(this.initialState); this._cache = null;
	};
	StateMatrixBranch.prototype.arrays = function () {
		return [this.keyW, this.valueW, this.queryW, this.rowW, this.colW,
			this.writeW, this.readoutW, this.skipW, this.rowBias, this.colBias,
			this.readoutBias, this.initialState, this.state, this.scalars];
	};

	/* Gated DeltaNet: S' = α·S·(I − β·k·kᵀ) + β·v·kᵀ, out =
	 * tanh(readout·S'·q); α/β input-dependent gates. */
	function GatedDeltaBranch(offset) {
		var s1 = 1.0 / Math.sqrt(DIM);
		this.queryW = chimeraInit(DIM, DIM, 1500001, s1, offset);
		this.keyW = chimeraInit(DIM, DIM, 1600001, s1, offset);
		this.valueW = chimeraInit(DIM, DIM, 1700001, s1, offset);
		this.gateW = chimeraInit(2, DIM, 1800001, 0.1, offset);
		this.gateBias = Float32Array.from([1.5, -0.5]);
		this.readoutW = chimeraInit(DIM, DIM, 1900001, 0.04, offset);
		for (var i = 0; i < DIM; i++) this.readoutW[i * DIM + i] += 0.7;
		this.readoutBias = new Float32Array(DIM);
		this.state = new Float32Array(DIM * DIM);
		this.scalars = new Float32Array(4);
		this._cache = null;
	}
	GatedDeltaBranch.prototype.step = function (x) {
		x = chimeraSanitizeVec(x);
		function unit(v) {
			var n = Math.max(chimeraNorm(v), 1e-6), out = new Float32Array(DIM);
			for (var i = 0; i < DIM; i++) out[i] = v[i] / n;
			return out;
		}
		var q = unit(chimeraMatVec(this.queryW, DIM, DIM, x, null));
		var k = unit(chimeraMatVec(this.keyW, DIM, DIM, x, null));
		var v = chimeraTanh(chimeraMatVec(this.valueW, DIM, DIM, x, null));
		var gates = chimeraMatVec(this.gateW, 2, DIM, x, this.gateBias);
		var alpha = 0.8 + 0.2 * sigmoid(gates[0]);
		var beta = 0.5 * sigmoid(gates[1]);
		var next = new Float32Array(DIM * DIM);
		for (var r = 0; r < DIM; r++) {
			var proj = 0;
			for (var c = 0; c < DIM; c++) proj += this.state[r * DIM + c] * k[c];
			for (var d = 0; d < DIM; d++) {
				next[r * DIM + d] = alpha * (this.state[r * DIM + d] -
					beta * proj * k[d]) + beta * v[r] * k[d];
			}
		}
		this.state = next;
		var raw = chimeraMatVec(this.state, DIM, DIM, q, null);
		var out = chimeraTanh(chimeraMatVec(this.readoutW, DIM, DIM, raw,
			this.readoutBias));
		this._cache = { x: Float32Array.from(x), raw: raw, out: out,
			alpha: alpha, beta: beta };
		this.scalars[0]++;
		return out;
	};
	GatedDeltaBranch.prototype.train = function (x, target, lr) {
		target = chimeraSanitizeVec(target);
		lr = chimeraSanitizeLr(lr, 0);
		if (chimeraCacheStale(this._cache, x)) this.step(x);
		var err = chimeraTrainReadout(this.readoutW, this.readoutBias,
			this._cache.raw, this._cache.out, target, lr);
		this.scalars[1] = err;
		return err;
	};
	GatedDeltaBranch.prototype.reset = function () {
		this.state.fill(0); this._cache = null;
	};
	GatedDeltaBranch.prototype.arrays = function () {
		return [this.queryW, this.keyW, this.valueW, this.gateW, this.gateBias,
			this.readoutW, this.readoutBias, this.state, this.scalars];
	};

	/* ROSA: 16 channels × 4-bit sign-suffix pattern → learned code
	 * vectors (KeimKern core ROSA design), plus next-bit counts.
	 * Step predicts from the suffix BEFORE seeing x, then absorbs
	 * x's sign bits — a discrete pattern memory over the stream. */
	function RosaBranch(offset) {
		this.channels = 16; this.patterns = 16;
		this.codes = chimeraInit(16 * 16, DIM, 2000001, 0.08, offset);
		this.counts = new Float32Array(16 * 16 * 2);
		this.history = new Float32Array(16 * 4);
		this.prevPatterns = new Float32Array(16).fill(-1);
		this.scalars = new Float32Array(4);
		this._cache = null;
	}
	RosaBranch.prototype.patternOf = function (channel) {
		var p = 0;
		for (var b = 0; b < 4; b++) p = p * 2 + (this.history[channel * 4 + b] ? 1 : 0);
		return p;
	};
	RosaBranch.prototype.step = function (x) {
		x = chimeraSanitizeVec(x);
		var out = new Float32Array(DIM);
		var used = new Float32Array(16);
		for (var c = 0; c < 16; c++) {
			var p = this.patternOf(c);
			used[c] = p;
			var base = (c * 16 + p) * DIM;
			for (var i = 0; i < DIM; i++) out[i] += this.codes[base + i] / 4;
		}
		for (var c2 = 0; c2 < 16; c2++) {
			var bit = (x[c2] + x[c2 + 16]) >= 0 ? 1 : 0;
			this.counts[(c2 * 16 + used[c2]) * 2 + bit]++;
			for (var b = 0; b < 3; b++) {
				this.history[c2 * 4 + b] = this.history[c2 * 4 + b + 1];
			}
			this.history[c2 * 4 + 3] = bit;
		}
		this.prevPatterns.set(used);
		this._cache = { x: Float32Array.from(x), out: out,
			patterns: used };
		this.scalars[0]++;
		return out;
	};
	RosaBranch.prototype.nextBitProb = function (channel) {
		var p = this.patternOf(channel);
		var n0 = this.counts[(channel * 16 + p) * 2];
		var n1 = this.counts[(channel * 16 + p) * 2 + 1];
		return (n1 + 1) / (n0 + n1 + 2);
	};
	RosaBranch.prototype.train = function (x, target, lr) {
		target = chimeraSanitizeVec(target);
		lr = chimeraSanitizeLr(lr, 0);
		if (chimeraCacheStale(this._cache, x)) this.step(x);
		var c = this._cache, err = chimeraMse(c.out, target);
		for (var ch = 0; ch < 16; ch++) {
			var base = (ch * 16 + c.patterns[ch]) * DIM;
			for (var i = 0; i < DIM; i++) {
				this.codes[base + i] += lr * (target[i] - c.out[i]) / 16;
			}
		}
		chimeraClamp(this.codes, 4);
		this.scalars[1] = err;
		return err;
	};
	RosaBranch.prototype.reset = function () {
		this.history.fill(0); this.prevPatterns.fill(-1); this._cache = null;
	};
	RosaBranch.prototype.arrays = function () {
		return [this.codes, this.counts, this.history, this.prevPatterns,
			this.scalars];
	};

	/* SuLoRA: routed subspace experts. delta = Σ_r α·prob_e·
	 * (basis_r·x)·subspace_e over top-rank routed experts.
	 * Subspaces zero-init (identity) and trained online / from
	 * verified traces — gradient wrt subspaces, router, basis. */
	function SuLoraBranch(offset) {
		this.rank = 4; this.expertCount = 8; this.alpha = 16;
		this.basis = chimeraInit(this.rank, DIM, 2100001, 0.5, offset);
		this.router = chimeraInit(this.expertCount, DIM, 2200001, 0.1, offset);
		this.subspaces = new Float32Array(this.expertCount * DIM);
		this.scalars = new Float32Array(4);
		this._cache = null;
	}
	SuLoraBranch.prototype.forward = function (x) {
		x = chimeraSanitizeVec(x);
		var logits = chimeraMatVec(this.router, this.expertCount, DIM, x, null);
		var max = Math.max.apply(null, Array.from(logits));
		var exps = Array.from(logits).map(function (l) { return Math.exp(l - max); });
		var denom = Math.max(exps.reduce(function (a, b) { return a + b; }, 0), 1e-12);
		var probs = exps.map(function (v) { return v / denom; });
		var selected = probs.map(function (p, idx) { return [p, idx]; })
			.sort(function (a, b) { return b[0] - a[0] || a[1] - b[1]; })
			.slice(0, this.rank).map(function (pair) { return pair[1]; });
		var proj = [];
		for (var r = 0; r < this.rank; r++) {
			var s = 0;
			for (var i = 0; i < DIM; i++) s += this.basis[r * DIM + i] * x[i];
			proj.push(s);
		}
		var delta = new Float32Array(DIM);
		for (var r2 = 0; r2 < this.rank; r2++) {
			var e = selected[r2], coef = this.alpha * probs[e] * proj[r2];
			for (var o = 0; o < DIM; o++) delta[o] += coef * this.subspaces[e * DIM + o];
		}
		this._cache = { x: Float32Array.from(x), probs: probs,
			selected: selected, proj: proj, delta: delta };
		return delta;
	};
	SuLoraBranch.prototype.step = function (x) {
		var delta = this.forward(x);
		this.scalars[0]++;
		return delta;
	};
	/** Train toward a desired residual delta. Returns MSE. */
	SuLoraBranch.prototype.train = function (x, targetDelta, lr) {
		targetDelta = chimeraSanitizeVec(targetDelta);
		lr = chimeraSanitizeLr(lr, 0);
		var delta = this.forward(x), c = this._cache;
		var err = chimeraMse(delta, targetDelta);
		var grad = new Float32Array(DIM); // dL/ddelta, L = MSE
		for (var i = 0; i < DIM; i++) grad[i] = 2 * (delta[i] - targetDelta[i]) / DIM;
		var expertGrad = new Array(this.expertCount).fill(0);
		for (var r = 0; r < this.rank; r++) {
			var e = c.selected[r];
			var coef = this.alpha * c.probs[e] * c.proj[r];
			var dotSub = 0;
			for (var o = 0; o < DIM; o++) {
				dotSub += grad[o] * this.subspaces[e * DIM + o];
				this.subspaces[e * DIM + o] -= lr * coef * grad[o];
			}
			expertGrad[e] += this.alpha * c.proj[r] * dotSub;
			var dproj = this.alpha * c.probs[e] * dotSub;
			for (var j = 0; j < DIM; j++) this.basis[r * DIM + j] -= lr * dproj * c.x[j];
		}
		var meanGrad = 0;
		for (var e2 = 0; e2 < this.expertCount; e2++) {
			meanGrad += c.probs[e2] * expertGrad[e2];
		}
		for (var e3 = 0; e3 < this.expertCount; e3++) {
			var dlogit = c.probs[e3] * (expertGrad[e3] - meanGrad);
			for (var j2 = 0; j2 < DIM; j2++) {
				this.router[e3 * DIM + j2] -= lr * dlogit * c.x[j2];
			}
		}
		chimeraClamp(this.subspaces, 4);
		chimeraClamp(this.basis, 4);
		chimeraClamp(this.router, 4);
		this.scalars[1] = err;
		return err;
	};
	SuLoraBranch.prototype.subspaceNorm = function () {
		return chimeraNorm(this.subspaces);
	};
	SuLoraBranch.prototype.reset = function () { this._cache = null; };
	SuLoraBranch.prototype.arrays = function () {
		return [this.basis, this.router, this.subspaces, this.scalars];
	};

	/* TTT-E2E hidden state: fast-weight matrix W trained at test
	 * time by an inner loop on (k=norm(Kx), v=Vx) support pairs —
	 * prediction-error rank-one updates eta·(v−Wk)·kᵀ/(k·k+eps),
	 * forgetting toward the slow init W0. Query reads W·norm(Qx).
	 * This replaces the opaque tttBlob with computed state. */
	function TttBranch(offset) {
		var s1 = 1.0 / Math.sqrt(DIM);
		this.projK = chimeraInit(DIM, DIM, 2300001, s1, offset);
		this.projQ = chimeraInit(DIM, DIM, 2400001, s1, offset);
		this.projV = chimeraInit(DIM, DIM, 2500001, s1, offset);
		this.w0 = chimeraInit(DIM, DIM, 2600001, 0.1, offset);
		this.w = Float32Array.from(this.w0);
		this.scalars = new Float32Array(4);
		this.scalars[2] = 0.35; // inner-loop eta (learnable, adapted)
		this._cache = null;
	}
	TttBranch.prototype._kvq = function (x) {
		function normed(v) {
			var n = Math.max(chimeraNorm(v), 1e-6), out = new Float32Array(DIM);
			for (var i = 0; i < DIM; i++) out[i] = v[i] / n;
			return out;
		}
		return {
			k: normed(chimeraMatVec(this.projK, DIM, DIM, x, null)),
			q: normed(chimeraMatVec(this.projQ, DIM, DIM, x, null)),
			v: chimeraTanh(chimeraMatVec(this.projV, DIM, DIM, x, null)),
		};
	};
	/** Prediction MSE for x under current fast weights (no update). */
	TttBranch.prototype.predictionError = function (x) {
		var kvq = this._kvq(chimeraSanitizeVec(x));
		return chimeraMse(chimeraMatVec(this.w, DIM, DIM, kvq.k, null), kvq.v);
	};
	TttBranch.prototype.step = function (x) {
		x = chimeraSanitizeVec(x);
		var kvq = this._kvq(x);
		var eta = this.scalars[2];
		var errBefore = chimeraMse(
			chimeraMatVec(this.w, DIM, DIM, kvq.k, null), kvq.v);
		for (var inner = 0; inner < 3; inner++) {
			var pred = chimeraMatVec(this.w, DIM, DIM, kvq.k, null);
			var denom = 0.1;
			for (var d = 0; d < DIM; d++) denom += kvq.k[d] * kvq.k[d];
			var stepEta = eta / (1 + inner);
			for (var r = 0; r < DIM; r++) {
				var e = kvq.v[r] - pred[r];
				for (var c = 0; c < DIM; c++) {
					this.w[r * DIM + c] += stepEta * e * kvq.k[c] / denom;
				}
			}
		}
		/* Forgetting: relax fast weights toward slow init. */
		for (var i = 0; i < this.w.length; i++) {
			this.w[i] = 0.999 * this.w[i] + 0.001 * this.w0[i];
		}
		chimeraClamp(this.w, 4);
		var out = chimeraTanh(chimeraMatVec(this.w, DIM, DIM, kvq.q, null));
		this._cache = { x: Float32Array.from(x), kvq: kvq, out: out,
			errBefore: errBefore };
		this.scalars[0]++;
		this.scalars[1] = errBefore;
		this.scalars[3]++; // ttt updates
		return out;
	};
	/** Outer-loop gradient for Q/V projections (norm Jacobian
	 * approximated as identity — documented JS-scale choice). */
	TttBranch.prototype.train = function (x, target, lr) {
		target = chimeraSanitizeVec(target);
		lr = chimeraSanitizeLr(lr, 0);
		if (chimeraCacheStale(this._cache, x)) this.step(x);
		var c = this._cache, err = chimeraMse(c.out, target);
		var dpre = new Float32Array(DIM);
		for (var i = 0; i < DIM; i++) {
			dpre[i] = (c.out[i] - target[i]) * (1 - c.out[i] * c.out[i]) / DIM;
		}
		for (var r = 0; r < DIM; r++) {
			var dq = 0;
			for (var cIdx = 0; cIdx < DIM; cIdx++) dq += this.w[cIdx * DIM + r] * dpre[cIdx];
			for (var j = 0; j < DIM; j++) {
				this.projQ[r * DIM + j] -= lr * dq * c.x[j];
				this.projV[r * DIM + j] -= lr * dpre[r] * c.x[j];
			}
		}
		/* Adapt inner eta by surprise: larger error, larger steps,
		 * bounded — meta-learned scalar, not a fixed constant. */
		this.scalars[2] = Math.max(0.05, Math.min(0.9,
			this.scalars[2] * (err > 0.01 ? 1.01 : 0.999)));
		chimeraClamp(this.projQ, 4);
		chimeraClamp(this.projV, 4);
		return err;
	};
	TttBranch.prototype.reset = function () {
		this.w.set(this.w0); this._cache = null;
	};
	TttBranch.prototype.arrays = function () {
		return [this.projK, this.projQ, this.projV, this.w0, this.w, this.scalars];
	};

	/* JEPA latent predictor (first-class Chimera branch, Stanley
	 * 2026-12-25 "Keep JEPA in Chimera too"): context encoder
	 * ctx=tanh(Wc·prev), predictor pred=tanh(Wp·ctx), target
	 * encoder Wt = EMA(Wc) with stop-gradient target tanh(Wt·x),
	 * energy = MSE(pred, target), SIGReg-style anti-collapse
	 * regularizer (mean drift + variance-collapse penalty with
	 * gradient) at JS scale. Trainable online, unseeded. */
	function JepaBranch(offset) {
		this.contextW = chimeraInit(DIM, DIM, 2700001, 0.2, offset);
		this.predW = chimeraInit(DIM, DIM, 2750001, 0.2, offset);
		this.targetW = Float32Array.from(this.contextW); // EMA of contextW
		this.prev = new Float32Array(DIM);
		/* steps, energyEma, hasPrev, sigreg, predVariance, |predMean| */
		this.scalars = new Float32Array(8);
		this._cache = null;
	}
	JepaBranch.prototype.encode = function (x) {
		return chimeraTanh(chimeraMatVec(this.contextW, DIM, DIM, x, null));
	};
	JepaBranch.prototype.predictFrom = function (ctx) {
		return chimeraTanh(chimeraMatVec(this.predW, DIM, DIM, ctx, null));
	};
	JepaBranch.prototype.latentStats = function () {
		return {
			steps: this.scalars[0], energyEma: this.scalars[1],
			sigreg: this.scalars[3], predVariance: this.scalars[4],
			predMeanAbs: this.scalars[5],
		};
	};
	JepaBranch.prototype._trainStep = function (feat, ctx, pred, targetVec, lr) {
		/* SIGReg-lite statistics on the prediction latent. */
		var mean = 0, i;
		for (i = 0; i < DIM; i++) mean += pred[i] / DIM;
		var variance = 0;
		for (i = 0; i < DIM; i++) {
			variance += (pred[i] - mean) * (pred[i] - mean) / DIM;
		}
		var sigreg = mean * mean + (variance - 0.25) * (variance - 0.25);
		this.scalars[3] = sigreg;
		this.scalars[4] = variance;
		this.scalars[5] = Math.abs(mean);
		var dctx = new Float32Array(DIM);
		for (var r = 0; r < DIM; r++) {
			var dpre = (pred[r] - targetVec[r]) * (1 - pred[r] * pred[r]) / DIM +
				0.01 * (2 * mean / DIM + 4 * (variance - 0.25) *
					(pred[r] - mean) / DIM) * (1 - pred[r] * pred[r]);
			for (var c = 0; c < DIM; c++) {
				dctx[c] += this.predW[r * DIM + c] * dpre;
				this.predW[r * DIM + c] -= lr * dpre * ctx[c];
			}
		}
		for (var r2 = 0; r2 < DIM; r2++) {
			var dctxPre = dctx[r2] * (1 - ctx[r2] * ctx[r2]);
			for (var c2 = 0; c2 < DIM; c2++) {
				this.contextW[r2 * DIM + c2] -= lr * dctxPre * feat[c2];
			}
		}
		chimeraClamp(this.predW, 4);
		chimeraClamp(this.contextW, 4);
		/* EMA target encoder (stop-gradient by construction). */
		for (var t = 0; t < this.targetW.length; t++) {
			this.targetW[t] = 0.99 * this.targetW[t] + 0.01 * this.contextW[t];
		}
		return sigreg;
	};
	JepaBranch.prototype.step = function (x) {
		x = chimeraSanitizeVec(x);
		var out, energy = 0;
		if (this.scalars[2] > 0) {
			var ctx = this.encode(this.prev);
			var pred = this.predictFrom(ctx);
			var targetVec = chimeraTanh(
				chimeraMatVec(this.targetW, DIM, DIM, x, null));
			energy = chimeraMse(pred, targetVec);
			this._trainStep(this.prev, ctx, pred, targetVec, 2.0);
			out = pred;
			/* Honest EMA: the first measured energy seeds it
			 * (scalars[6] = hasEnergy), later energies blend.
			 * A loaded/reset branch never reports a stale or
			 * zero-diluted average as if it were measured. */
			this.scalars[1] = this.scalars[6] > 0 &&
				isFinite(this.scalars[1])
				? 0.95 * this.scalars[1] + 0.05 * energy : energy;
			this.scalars[6] = 1;
		} else {
			out = this.predictFrom(this.encode(x));
		}
		this._cache = { x: Float32Array.from(x), out: out, energy: energy };
		this.prev.set(x);
		this.scalars[2] = 1;
		this.scalars[0]++;
		return out;
	};
	JepaBranch.prototype.train = function (x, target, lr) {
		target = chimeraSanitizeVec(target);
		lr = chimeraSanitizeLr(lr, 0);
		if (chimeraCacheStale(this._cache, x)) this.step(x);
		var c = this._cache, err = chimeraMse(c.out, target);
		var feat = this.scalars[0] > 1 ? this.prev : c.x;
		var ctx = this.encode(feat);
		this._trainStep(feat, ctx, c.out, target, lr * 4);
		return err;
	};
	JepaBranch.prototype.reset = function () {
		this.prev.fill(0);
		/* hasPrev + measured statistics clear with the state:
		 * energyEma/SIGReg from before the reset are stale. */
		this.scalars[1] = 0; this.scalars[2] = 0;
		this.scalars[3] = 0; this.scalars[4] = 0;
		this.scalars[5] = 0; this.scalars[6] = 0;
		this._cache = null;
	};
	JepaBranch.prototype.arrays = function () {
		return [this.contextW, this.predW, this.targetW, this.prev, this.scalars];
	};

	/** Composed Chimera layer: gated parallel branch mix.
	 * options: { titans (shared TitansMemory), mode mac|mag|mal,
	 * seedOffset (knowledge/config-derived init offset) } */
	function ChimeraLayer(options) {
		options = options || {};
		this.titans = options.titans || new TitansMemory();
		this.mode = normalizeChimeraMode(options.mode);
		/* JEPA is a first-class Chimera branch (Stanley 2026-12-25);
		 * Plugins setting can disable it, default on. */
		this.jepaEnabled = options.jepaEnabled !== false;
		var offset = (options.seedOffset || 0) % 100000;
		this.branches = {
			liv: new LivBranch(offset),
			stateMatrix: new StateMatrixBranch(offset),
			gatedDelta: new GatedDeltaBranch(offset),
			rosa: new RosaBranch(offset),
			sulora: new SuLoraBranch(offset),
			ttt: new TttBranch(offset),
			jepa: new JepaBranch(offset),
		};
		/* Per-branch output gains: branch mechanisms have different
		 * natural output scales (Titans read is Rust-parity small,
		 * SuLoRA delta is residual-scale); gains equalize them at
		 * latent scale. Train targets are gain-compensated. */
		this.branchGains = { liv: 4, stateMatrix: 2, gatedDelta: 12,
			rosa: 8, sulora: 1, ttt: 3, jepa: 2, titans: 6 };
		this.gateW = chimeraInit(CHIMERA_BRANCHES.length, DIM, 2800001, 0.1, offset);
		this.gateBias = new Float32Array(CHIMERA_BRANCHES.length);
		this.scalars = new Float32Array(8); // calls, trainCalls, lastErr, modeCode,
		// titansUpdates, titansSkipped, titansSurpriseEma, titansLastSurprise
		this.scalars[3] = this.mode === 'mac' ? 1 : this.mode === 'mag' ? 2 : 0;
		this.lastWeights = null;
		this.lastBranchOutputs = null;
		this.lastOutput = null;
		this._lastStream = null;
		this._lastInput = null;
	}
	ChimeraLayer.prototype.setMode = function (mode) {
		this.mode = normalizeChimeraMode(mode);
		this.scalars[3] = this.mode === 'mac' ? 1 : this.mode === 'mag' ? 2 : 0;
		return this.mode;
	};
	ChimeraLayer.prototype.step = function (x) {
		/* Security guard: bounded finite input, whatever the caller. */
		var input = chimeraSanitizeVec(x);
		var titansRead0 = this.titans.read(input);
		var persistentMean = this.titans.persistentMean();
		var context = input;
		if (this.mode === 'mac') {
			/* Memory-as-context: retrieved memory + persistent
			 * tokens join the stream every branch sees. */
			context = new Float32Array(DIM);
			for (var m = 0; m < DIM; m++) {
				context[m] = Math.tanh(input[m] + 0.5 * titansRead0[m] +
					0.25 * persistentMean[m]);
			}
		}
		var livOut = this.branches.liv.step(context);
		var stream = new Float32Array(DIM);
		for (var s = 0; s < DIM; s++) {
			stream[s] = Math.tanh(context[s] + 0.5 * livOut[s]);
		}
		var outputs = {
			liv: livOut,
			stateMatrix: this.branches.stateMatrix.step(stream),
			gatedDelta: this.branches.gatedDelta.step(stream),
			rosa: this.branches.rosa.step(stream),
			sulora: this.branches.sulora.step(stream),
			ttt: this.branches.ttt.step(stream),
			jepa: this.jepaEnabled ? this.branches.jepa.step(stream)
				: new Float32Array(DIM),
			titans: this.titans.read(stream),
		};
		var logits = chimeraMatVec(this.gateW, CHIMERA_BRANCHES.length, DIM,
			stream, this.gateBias);
		var maxLogit = Math.max.apply(null, Array.from(logits));
		var exps = Array.from(logits).map(function (l) { return Math.exp(l - maxLogit); });
		if (!this.jepaEnabled) {
			exps[CHIMERA_BRANCHES.indexOf('jepa')] = 0;
		}
		var denom = Math.max(exps.reduce(function (a, b) { return a + b; }, 0), 1e-12);
		var weights = {}, mix = new Float32Array(DIM), branchNorms = {};
		for (var b = 0; b < CHIMERA_BRANCHES.length; b++) {
			var name = CHIMERA_BRANCHES[b];
			weights[name] = exps[b] / denom;
			var gain = this.branchGains[name];
			var gained = new Float32Array(DIM);
			for (var o = 0; o < DIM; o++) {
				gained[o] = gain * outputs[name][o];
				mix[o] += weights[name] * gained[o];
			}
			outputs[name] = gained;
			branchNorms[name] = chimeraNorm(gained);
		}
		var output = new Float32Array(DIM);
		if (this.mode === 'mag') {
			/* Memory-as-gate: Titans read + persistent tokens gate
			 * the mixed stream elementwise. */
			for (var g = 0; g < DIM; g++) {
				output[g] = Math.tanh(mix[g] + 0.25 * stream[g]) *
					(0.25 + 1.5 * sigmoid(titansRead0[g] + persistentMean[g]));
			}
		} else {
			/* MAL (memory-as-layer) and MAC: Titans is a branch in
			 * the mix; residual stream keeps the layer grounded. */
			for (var o2 = 0; o2 < DIM; o2++) {
				output[o2] = Math.tanh(mix[o2] + 0.25 * stream[o2]);
			}
		}
		this.scalars[0]++;
		this.lastWeights = weights;
		this.lastBranchOutputs = outputs;
		this.lastOutput = output;
		this._lastStream = stream;
		this._lastInput = input;
		return {
			output: output, weights: weights, branchOutputs: outputs,
			branchNorms: branchNorms, mode: this.mode,
			calls: this.scalars[0],
			titansRead: titansRead0,
			jepaEnergy: this.branches.jepa.scalars[1],
			tttError: this.branches.ttt.scalars[1],
		};
	};
	/** Online training toward a target latent (Brain.process calls
	 * this with the DEQ latent; TeacherDistiller via trainVerified
	 * with verified response bundles). Titans write is the
	 * surprise-gated associative memory update. Returns surprise. */
	ChimeraLayer.prototype.train = function (x, target, options) {
		options = options || {};
		var lr = chimeraSanitizeLr(options.lr, 0.05);
		var gate = options.gate == null ? 0
			: isFinite(Number(options.gate)) ? Number(options.gate) : 0;
		x = chimeraSanitizeVec(x);
		target = chimeraSanitizeVec(target);
		/* Train on the CURRENT input: a stream cached from a
		 * different input is stale and must be recomputed. */
		if (!this._lastStream || !this._lastInput ||
			chimeraCacheStale({ x: this._lastInput }, x)) {
			var callsBefore = this.scalars[0];
			this.step(x);
			this.scalars[0] = callsBefore;
		}
		var stream = this._lastStream;
		var errors = {};
		var self = this;
		function scaled(name) {
			var out = new Float32Array(DIM), gain = self.branchGains[name];
			for (var i = 0; i < DIM; i++) out[i] = target[i] / gain;
			return out;
		}
		errors.liv = this.branches.liv.train(stream, scaled('liv'), lr);
		errors.stateMatrix = this.branches.stateMatrix.train(
			stream, scaled('stateMatrix'), lr);
		errors.gatedDelta = this.branches.gatedDelta.train(
			stream, scaled('gatedDelta'), lr);
		errors.rosa = this.branches.rosa.train(stream, scaled('rosa'), lr);
		var residual = new Float32Array(DIM);
		for (var i = 0; i < DIM; i++) residual[i] = target[i] - stream[i];
		errors.sulora = this.branches.sulora.train(stream, residual, lr * 4);
		errors.ttt = this.branches.ttt.train(stream, scaled('ttt'), lr);
		errors.jepa = this.jepaEnabled
			? this.branches.jepa.train(stream, scaled('jepa'), lr) : 0;
		var surprise = this.titans.write(x, target, gate);
		/* Gate (mix) gradient: softmax Jacobian through branch mix. */
		if (this.lastWeights && this.lastBranchOutputs && this.lastOutput) {
			var dMix = new Float32Array(DIM);
			for (var d = 0; d < DIM; d++) {
				dMix[d] = (this.lastOutput[d] - target[d]) *
					(1 - this.lastOutput[d] * this.lastOutput[d]) / DIM;
			}
			var dots = CHIMERA_BRANCHES.map(function (name) {
				var s = 0, out = this.lastBranchOutputs[name];
				for (var j = 0; j < DIM; j++) s += dMix[j] * out[j];
				return s;
			}.bind(this));
			var meanDot = 0;
			for (var b = 0; b < CHIMERA_BRANCHES.length; b++) {
				meanDot += this.lastWeights[CHIMERA_BRANCHES[b]] * dots[b];
			}
			for (var b2 = 0; b2 < CHIMERA_BRANCHES.length; b2++) {
				var dlogit = this.lastWeights[CHIMERA_BRANCHES[b2]] *
					(dots[b2] - meanDot);
				for (var j2 = 0; j2 < DIM; j2++) {
					this.gateW[b2 * DIM + j2] -= lr * dlogit * stream[j2];
				}
				this.gateBias[b2] -= lr * dlogit;
			}
			chimeraClamp(this.gateW, 4);
		}
		this.scalars[1]++;
		this.scalars[2] = chimeraMse(this.lastOutput || stream, target);
		this.lastTrainErrors = errors;
		return surprise;
	};
	/** Verified-trace training (TeacherDistiller): stronger step,
	 * SuLoRA residual emphasized so subspaces leave identity. */
	ChimeraLayer.prototype.trainVerified = function (x, y) {
		x = chimeraSanitizeVec(x);
		y = chimeraSanitizeVec(y);
		this.step(x);
		var surprise = this.train(x, y, { lr: 0.3, gate: 0 });
		var residual = new Float32Array(DIM);
		for (var i = 0; i < DIM; i++) residual[i] = y[i] - x[i];
		for (var pass = 0; pass < 3; pass++) {
			this.branches.sulora.train(x, residual, 0.5);
		}
		return surprise;
	};
	ChimeraLayer.prototype.resetState = function () {
		var self = this;
		Object.keys(this.branches).forEach(function (name) {
			self.branches[name].reset();
		});
		/* No stale attribution: weights/outputs from before
		 * the reset must not be reported as current. */
		this._lastStream = null;
		this._lastInput = null;
		this.lastWeights = null;
		this.lastBranchOutputs = null;
		this.lastOutput = null;
		this.lastTrainErrors = null;
	};
	ChimeraLayer.prototype._arrays = function () {
		var list = [this.gateW, this.gateBias, this.scalars,
			this.titans.w1, this.titans.w2, this.titans.b1, this.titans.b2,
			this.titans.persistent, this.titans.momentum, this.titans.momentumB];
		var self = this;
		['liv', 'stateMatrix', 'gatedDelta', 'rosa', 'sulora', 'ttt', 'jepa']
			.forEach(function (name) {
				list = list.concat(self.branches[name].arrays());
			});
		return list;
	};
	/** Flat f32 pack for KEIMBRN1 tail persistence (versioned).
	 * Layout: [version=2, modeCode, ..._arrays() in fixed order]
	 * (v1 packs from earlier 2026-12-25 builds still load: JEPA
	 * context encoder seeded from its target encoder).
	 * On-device only (IndexedDB/localStorage via BrainStore). */
	ChimeraLayer.prototype.serializePack = function () {
		this.scalars[4] = this.titans.updates;
		this.scalars[5] = this.titans.skipped;
		this.scalars[6] = this.titans.surpriseEma;
		this.scalars[7] = this.titans.lastSurprise;
		var arrays = this._arrays();
		var total = 2;
		arrays.forEach(function (a) { total += a.length; });
		var pack = new Float32Array(total);
		pack[0] = 2;
		pack[1] = this.scalars[3];
		var at = 2;
		arrays.forEach(function (a) { pack.set(a, at); at += a.length; });
		return pack;
	};
	ChimeraLayer.prototype.loadPack = function (pack) {
		/* Fail-closed, validate fully BEFORE any array moves:
		 * strict numeric types, exact length for the version,
		 * finite values in a sane range. A corrupt pack (e.g.
		 * 3e38 weights) is rejected whole, never half-loaded
		 * into a poisoned layer. */
		if (!pack || typeof pack.length !== 'number') {
			throw new Error('chimera pack dimension mismatch');
		}
		var raw = pack;
		if (!(raw instanceof Float32Array)) {
			for (var ri = 0; ri < raw.length; ri++) {
				if (typeof raw[ri] !== 'number') {
					throw new Error('non-numeric value in chimera pack');
				}
			}
			pack = Float32Array.from(raw);
		}
		for (var i = 0; i < pack.length; i++) {
			if (!isFinite(pack[i]) || Math.abs(pack[i]) > 1e6) {
				throw new Error('value out of range in chimera pack');
			}
		}
		if (pack[1] !== 0 && pack[1] !== 1 && pack[1] !== 2) {
			throw new Error('chimera pack mode unsupported');
		}
		var jepa = this.branches.jepa;
		var arrays, total = 2, at;
		if (pack[0] === 1) {
			/* v1: JEPA had no context encoder, scalars were 4 wide. */
			arrays = this._arrays().slice();
			var jepaAt = arrays.indexOf(jepa.contextW);
			arrays.splice(jepaAt, 1);
			var oldScalars = new Float32Array(4);
			arrays[arrays.indexOf(jepa.scalars)] = oldScalars;
			arrays.forEach(function (a) { total += a.length; });
			if (pack.length !== total) {
				throw new Error('chimera pack dimension mismatch');
			}
			at = 2;
			arrays.forEach(function (a) {
				a.set(pack.subarray(at, at + a.length)); at += a.length;
			});
			jepa.scalars.set(oldScalars);
			jepa.contextW.set(jepa.targetW);
			/* v1 carried no energy-EMA flag: do not claim the
			 * loaded average was measured by this branch. */
			jepa.scalars[6] = jepa.scalars[1] !== 0 ? 1 : 0;
		} else if (pack[0] === 2) {
			arrays = this._arrays();
			arrays.forEach(function (a) { total += a.length; });
			if (pack.length !== total) {
				throw new Error('chimera pack dimension mismatch');
			}
			at = 2;
			arrays.forEach(function (a) {
				a.set(pack.subarray(at, at + a.length)); at += a.length;
			});
		} else {
			throw new Error('chimera pack version unsupported');
		}
		this.titans.updates = this.scalars[4];
		this.titans.skipped = this.scalars[5];
		this.titans.surpriseEma = this.scalars[6];
		this.titans.lastSurprise = this.scalars[7];
		this.setMode(pack[1] === 1 ? 'mac' : pack[1] === 2 ? 'mag' : 'mal');
		/* Loaded weights have no last step: clear stale
		 * attribution and every branch cache. */
		this._lastStream = null;
		this._lastInput = null;
		this.lastWeights = null;
		this.lastBranchOutputs = null;
		this.lastOutput = null;
		this.lastTrainErrors = null;
		var self = this;
		Object.keys(this.branches).forEach(function (name) {
			self.branches[name]._cache = null;
		});
		return this;
	};
	ChimeraLayer.prototype.attribution = function () {
		var top = null, topW = -1;
		if (this.lastWeights) {
			for (var name in this.lastWeights) {
				if (this.lastWeights[name] > topW) {
					topW = this.lastWeights[name]; top = name;
				}
			}
		}
		return {
			enabled: true, mode: this.mode, calls: this.scalars[0],
			trainCalls: this.scalars[1], weights: this.lastWeights,
			topBranch: top, topWeight: topW,
			suloraNorm: this.branches.sulora.subspaceNorm(),
			tttUpdates: this.branches.ttt.scalars[3],
			jepaEnergy: this.branches.jepa.scalars[1],
			jepa: this.branches.jepa.latentStats(),
			jepaEnabled: this.jepaEnabled,
			titansUpdates: this.titans.updates,
		};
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
		if (result.proofTrace && global.StanPressAIPlus &&
			global.StanPressAIPlus.renderProofTrace) {
			msg.appendChild(
				global.StanPressAIPlus.renderProofTrace(
					document, result.proofTrace));
		}
		if (result.citations && result.citations.length) {
			var cites = el('div', 'spai-cites', 'Sources: ');
			result.citations.forEach(function (cite, i) {
				if (i) cites.appendChild(document.createTextNode(' · '));
				var a = el('a', null, cite.title || cite.url);
				// Allowlist: relative or http(s) only — never javascript:/data: from hostile knowledge.
				a.href = /^(https?:\/\/|\/|\.\/|\.\.\/|#|[\w.-]+(?:\/[\w./-]*)?(?:[?#].*)?$)/i.test(String(cite.url || '')) && !/^\s*(javascript|data|vbscript):/i.test(String(cite.url || ''))
					? cite.url : '#';
				a.rel = 'noopener';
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
		var persona = personaFrom(options, kb);
		if (kb) kb.persona = persona;
		injectCss();
		root.classList.add('spai');
		var log = el('div', 'spai-log');
		log.setAttribute('aria-live', 'polite');
		var greeting = options.greeting ||
			'Hi! I\'m ' + persona.personaName + '. Ask me anything about this ' +
			'website. I answer from the site\'s own knowledge pack, entirely ' +
			'in your browser — nothing is sent anywhere.' +
			(persona.personaVoice ? ' Voice: ' + persona.personaVoice : '');
		var soulLine = kb && kb.identity
			? identityLines(kb.identity.soul)[0] : '';
		if (soulLine && !options.greeting) greeting += ' ' + soulLine;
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
				return kb.answerAsync ? kb.answerAsync(q)
					: kb.answer(q);
			}).then(function (result) {
				renderAnswer(log, result);
			});
		});
		root.appendChild(log);
		root.appendChild(form);
		/* Disclosures are fixed: persona settings rename the AI but
		 * cannot remove who developed it, nor the local-only privacy
		 * line (visitor packs/chats are never harvested). */
		root.appendChild(el('p', 'spai-note spai-disclosure',
			persona.personaName + ' is an Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute. ' +
			'Chimera+Pseudo-AI, client-side · answers cite their sources.'));
		root.appendChild(el('p', 'spai-note spai-privacy-disclosure',
			privacyDisclosure(persona.personaName)));
		if (global.StanPressAIAdditions &&
				global.StanPressAIAdditions.applyA11y) {
			try {
				global.StanPressAIAdditions.applyA11y(root, {
					config: global.STANPRESS_AI_CONFIG || {},
					label: 'Chat with ' + persona.personaName,
				});
			} catch (e) { /* a11y enhancement never breaks chat */ }
		}
		return { log: log, input: input, persona: persona };
	}

	/** Tiny per-page chat box: summarize this page + ask about it. */
	function mountWidget(kb, options) {
		options = options || {};
		var persona = personaFrom(options, kb);
		if (kb) kb.persona = persona;
		injectCss();
		var fab = el('button', 'spai-fab',
			options.label || ('Ask ' + persona.personaName));
		fab.setAttribute('aria-haspopup', 'dialog');
		var panel = el('section', 'spai-panel spai');
		panel.hidden = true;
		panel.setAttribute('role', 'dialog');
		panel.setAttribute('aria-label', 'Ask ' + persona.personaName + ' about this page');
		panel.appendChild(el('h2', null, persona.personaName));
		var quick = el('div', 'spai-quick');
		var summarizeBtn = el('button', 'spai-chip', 'Summarize this page');
		quick.appendChild(summarizeBtn);
		panel.appendChild(quick);
		var chatRoot = el('div');
		panel.appendChild(chatRoot);
		var chat = mountChat(chatRoot, kb, {
			persona: persona,
			greeting: 'I\'m ' + persona.personaName + '. I can summarize this ' +
				'page or answer questions about this website.' +
				(persona.personaVoice ? ' Voice: ' + persona.personaVoice : ''),
		});
		function pageText() {
			var main = document.querySelector('main, article') || document.body;
			return main.innerText || main.textContent || '';
		}
		summarizeBtn.addEventListener('click', function () {
			chat.log.appendChild(el('div', 'spai-msg spai-user', 'Summarize this page'));
			summarizeAsync(pageText(), 3).then(function (summary) {
				renderAnswer(chat.log, {
					text: summary || 'This page has too little text to summarize.',
					citations: [{ url: location.href, title: document.title || 'This page' }],
				});
			}, function (err) {
				renderAnswer(chat.log, {
					text: 'Could not summarize: ' + err.message,
					citations: [],
				});
			});
		});
		fab.addEventListener('click', function () {
			loadModule('stanpress-ai-reasoning.js',
				'StanPressAIReasoningCore');
			loadModule('stanpress-ai-plus.js', 'StanPressAIPlus');
			loadModule('stanpress-ai-skills.js', 'StanPressAISkills');
			loadModule('stanpress-ai-frontier-training.js', 'StanPressAIFrontierTraining');
			loadModule('stanpress-ai-frontier-knowledge.js', 'StanPressAIFrontierKnowledge');
			loadModule('stanpress-ai-frontier-code.js', 'StanPressAIFrontierCode');
			loadModule('stanpress-ai-frontier-weights.js', 'StanPressAIFrontierWeights');
			panel.hidden = !panel.hidden;
			if (!panel.hidden) chat.input.focus();
		});
		document.body.appendChild(panel);
		document.body.appendChild(fab);
		return { fab: fab, panel: panel, persona: persona };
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
				script.onload = function () { resolve(!!global[globalName]); };
				script.onerror = function () {
					/* Do not cache failures: a later force-load may retry. */
					delete moduleLoading[file];
					resolve(false);
				};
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
		if (/(\d\s*[-+*/%^]\s*\d|%\s+of|\bof\s+\d|choose\s+\d|dung:|dsep:|consecutive|together|\bkm\b|\bc to f\b)/i.test(q) ||
				/* MC + word problems: reason votes inside
				 * solveMc / competes with the ledger, so it
				 * must be loaded for those shapes too. */
				/\([A-F]\)/.test(q) ||
				(/\d/.test(q) && /\b(how many|how much|remain|left|total|each|equally)\b/i.test(q)))
			jobs.push(loadModule('stanpress-ai-reason.js', 'StanPressAIReason'));
		if (/^[a-z][a-z0-9-]*:/i.test(q.trim()) || /\b(sat|walksat|smt|datalog|knapsack|hungarian|stable matching|vickrey)\b/i.test(q))
			jobs.push(loadModule('stanpress-ai-symbolic.js', 'StanPressAISymbolic'));
		if (/^(ml|nlp|media|image|audio|table|chart|forecast|anomaly|cluster|classify|stem|readability):/i.test(q.trim()))
			jobs.push(loadModule('stanpress-ai-ml.js', 'StanPressAIML'));
		if (/^(task family:|procedural:|coding:|community:|session:|agent memory:)/i.test(q.trim()) || /\b(write|implement|code|function|program)\b[^?]*\b(gcd|vowels|two-fer|in (python|rust|javascript|gdscript))\b/i.test(q) ||
				codeRequestCue(q))
			jobs.push(loadModule('stanpress-ai-extra.js', 'StanPressAIExtra'));
		// Chat-shaped questions: KB facts + fluency/intent/long-form.
		jobs.push(loadModule('stanpress-ai-reasoning.js',
			'StanPressAIReasoningCore'));
		/* Architecture additions: sleep consolidation, router,
		 * proof traces, injection isolation, governor, adapters
		 * (plus) and code verification, multi-hop retrieval,
		 * skill library (skills) — lazy like the reasoning core. */
		jobs.push(loadModule('stanpress-ai-plus.js', 'StanPressAIPlus'));
		jobs.push(loadModule('stanpress-ai-skills.js',
			'StanPressAISkills'));
		jobs.push(loadModule('stanpress-ai-frontier-training.js', 'StanPressAIFrontierTraining'));
		jobs.push(loadModule('stanpress-ai-frontier-knowledge.js', 'StanPressAIFrontierKnowledge'));
		jobs.push(loadModule('stanpress-ai-frontier-code.js', 'StanPressAIFrontierCode'));
		jobs.push(loadModule('stanpress-ai-frontier-weights.js', 'StanPressAIFrontierWeights'));
		/* Phase-2 verify siblings: loaded only when BOTH
		 * code-verification toggles are on (Plugins settings);
		 * never in the default payload. */
		if (codeVerifyConfigOn()) {
			jobs.push(loadModule('stanpress-ai-verify.js',
				'StanPressAIVerify'));
			jobs.push(loadModule('stanpress-ai-verify-langs.js',
				'StanPressAIVerifyLangs'));
		}
		if (additionsConfigOn()) {
			jobs.push(loadModule('stanpress-ai-additions.js',
				'StanPressAIAdditions'));
		}
		jobs.push(loadModule('stanpress-ai-kb.js', 'StanPressAIKB'));
		jobs.push(loadModule('stanpress-ai-fluency.js', 'StanPressAIFluency'));
		return Promise.all(jobs).then(function () { return true; });
	}
	function ensureReasonModule(question) { return ensureModules(question); }

	function autoInit() {
		var harnessRoot = document.querySelector('[data-stanpress-ai-harness]');
		var chatRoot = document.querySelector('[data-stanpress-ai-chat]');
		var wantWidget = (document.body && document.body.hasAttribute('data-stanpress-ai-widget')) ||
			document.documentElement.hasAttribute('data-stanpress-ai-widget');
		if (!chatRoot && !harnessRoot && !wantWidget) return Promise.resolve(null);
		var start = function (index) {
			var kb = new KnowledgeBase(index, global.STANPRESS_AI_CONFIG || null);
			if (harnessRoot) {
				/* Coding harness is a lazy module: only ai-chat.html pays
				 * for it. Falls back to plain chat if it cannot load. */
				loadModule('stanpress-ai-harness.js', 'StanPressAIHarness')
					.then(function (ok) {
						if (ok && global.StanPressAIHarness) {
							var base = scriptBase();
							var abs = function (f) {
								return new URL(base + f, document.baseURI).href;
							};
							global.StanPressAIHarness.mountHarness(harnessRoot, kb, {
								engineUrl: abs('stanpress-ai.js'),
								harnessUrl: abs('stanpress-ai-harness.js'),
							});
						} else {
							mountChat(harnessRoot, kb);
						}
					});
			} else if (chatRoot) {
				/* Reasoning core + architecture additions
				 * lazy-load when chat opens. */
				loadModule('stanpress-ai-reasoning.js',
					'StanPressAIReasoningCore');
				loadModule('stanpress-ai-plus.js', 'StanPressAIPlus');
				loadModule('stanpress-ai-skills.js',
					'StanPressAISkills');
				loadModule('stanpress-ai-frontier-training.js',
					'StanPressAIFrontierTraining');
				loadModule('stanpress-ai-frontier-knowledge.js',
					'StanPressAIFrontierKnowledge');
				loadModule('stanpress-ai-frontier-code.js',
					'StanPressAIFrontierCode');
				loadModule('stanpress-ai-frontier-weights.js',
					'StanPressAIFrontierWeights');
				mountChat(chatRoot, kb);
			}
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
			version: '0.6.12',
			INDEX_VERSION: INDEX_VERSION,
			norm: norm, words: words, tokenize: tokenize, contentWords: contentWords,
			truncateSafe: truncateSafe, sliceSafe: sliceSafe,
			mcQuestionType: mcQuestionType, mcKbContribution: mcKbContribution,
			mcCorpusReliabilityFactor: mcCorpusReliabilityFactor,
			splitSentences: splitSentences, htmlToText: htmlToText, extractTitle: extractTitle,
			Bm25: Bm25, Brain: Brain, Cfc: Cfc, Deq: Deq,
		tokenHv: tokenHv, bundle: bundle, cosine: cosine,
		editDistance: editDistance, grammarFix: grammarFix,
		chunkText: chunkText, buildIndex: buildIndex, KnowledgeBase: KnowledgeBase,
		summarize: summarize, autocorrect: autocorrect,
		completions: completions, suggestMeta: suggestMeta,
		mountChat: mountChat, mountWidget: mountWidget, autoInit: autoInit,
		privacyDisclosure: privacyDisclosure,
		TitansMemory: TitansMemory, EsnRls: EsnRls, Hypernetwork: Hypernetwork,
		ChimeraLayer: ChimeraLayer, CHIMERA_BRANCHES: CHIMERA_BRANCHES,
		CalculatorGrounding: CalculatorGrounding,
		normalizeChimeraMode: normalizeChimeraMode,
		LivBranch: LivBranch, StateMatrixBranch: StateMatrixBranch,
		GatedDeltaBranch: GatedDeltaBranch, RosaBranch: RosaBranch,
		SuLoraBranch: SuLoraBranch, TttBranch: TttBranch,
		JepaBranch: JepaBranch,
		jepaMcts: jepaMcts, activeInference: activeInference, Calibration: Calibration,
		parseableAnswerKind: parseableAnswerKind, extractAnswer: extractAnswer,
		voteAnswers: voteAnswers, lzLen: lzLen, ncd: ncd,
		trainTree: trainTree, classifyByCompression: classifyByCompression,
		extractiveQa: extractiveQa, ensureReasonModule: ensureReasonModule, ensureModules: ensureModules,
		extractCodeBlocks: extractCodeBlocks,
		attachCodeVerification: attachCodeVerification,
		codeVerifyConfigOn: codeVerifyConfigOn, additionsConfigOn: additionsConfigOn,
		normalizePersona: normalizePersona, personaFrom: personaFrom,
		IDENTITY_FILES: IDENTITY_FILES, DEFAULT_IDENTITY: DEFAULT_IDENTITY,
		normalizeIdentity: normalizeIdentity, identityFrom: identityFrom,
		identityLines: identityLines, identityAnswer: identityAnswer,
		applyPersonality: applyPersonality, memoryProposal: memoryProposal,
		appendMemory: appendMemory,
		/* browser seams (full-scale adapters, caller-configured URLs) */
		SEAM_LIMITS: SEAM_LIMITS, inputToBlob: inputToBlob,
		decodeImageBlob: decodeImageBlob, decodeImageFile: decodeImageBlob,
		attachFileInput: attachFileInput,
		analyzeImageBlob: analyzeImageBlob, ocrImageBlob: ocrImageBlob,
		decodeAudioBlob: decodeAudioBlob, analyzeAudioBlob: analyzeAudioBlob,
		extractVideoFrames: extractVideoFrames,
		analyzeVideoBlob: analyzeVideoBlob, analyzeMediaFile: analyzeMediaFile,
		validHttpUrl: validHttpUrl, fetchUrlText: fetchUrlText,
		fetchAndSummarize: fetchAndSummarize, summarizeUrl: summarizeUrl,
		summarizeAsync: summarizeAsync,
				finalizeAnswerAsync: finalizeAnswerAsync,
				ensureFluencyModule: ensureFluencyModule,
				inspectNaturalRouteAsync: inspectNaturalRouteAsync,
				ensureMlModule: ensureMlModule,
		createMcpFetchTransport: createMcpFetchTransport,
		executeMcpPlanAsync: executeMcpPlanAsync,
		postJsonToEndpoint: postJsonToEndpoint,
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
