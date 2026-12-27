/**
 * Orion-Synthexis Coding Harness by STANBEYOND — lazy module loaded only
 * on the ai-chat.html page. Turns the chat page into a full client-side
 * coding harness on free static hosting (GitHub/Cloudflare Pages):
 * three-layer Knowledge Packs (visitor > developer > website), a virtual
 * project workspace (OPFS / File System Access / zip), a sandboxed
 * verifier loop with accept/reject diffs, Web Worker execution with
 * main-thread fallback, and exportable learned skills.
 *
 * Pure HTML/CSS/JS. No WASM, no GGUF, no Seed AI, no server, no API
 * keys. Visitor packs and workspaces live only in the visitor's browser
 * (IndexedDB/OPFS) and never touch the site repo or host bandwidth.
 * TypeScript diagnostics lazy-load the TypeScript compiler from a CDN
 * on first use (documented in docs/stanpress-ai.md); offline, a local
 * syntax check runs instead and says so. Python/Rust/C checks are
 * tokenizer/AST-shape checks in JS — never claimed as compilation.
 *
 * Unified architecture: the harness is an input surface of the ONE
 * executive (MlBrain over the core Brain, stanpress-ai-ml.js), not
 * a separate answer path. Layered retrieval / identity / core-KB
 * candidates all route through the executive's unified selection
 * (selectAnswer: calculator gate, CfC/DEQ/Chimera/reasoning
 * bottleneck, latent/uncertainty/reasoning scoring, calibrated
 * confidence). The worker importScripts engine + 100M reasoning
 * core + architecture additions (router/governor) + ML executive
 * + harness, with the WP Admin -> Plugins settings
 * (STANPRESS_AI_CONFIG) passed into the worker, so selection runs
 * fully unified in-worker under the owner's settings; a realm
 * without the ML module runs the degraded core-only form of the
 * same contract and attribution says so.
 *
 * GPL-2.0-or-later (part of StanPress Beyond); mechanisms MIT.
 */
(function (global) {
'use strict';

var VERSION = '0.6.11';
var LAYERS = ['identity', 'identity-dev', 'visitor', 'developer', 'site'];
var LAYER_LABEL = {
		identity: 'Your identity file',
		'identity-dev': 'Site identity file',
		visitor: 'Your pack',
		developer: 'Developer pack',
		site: 'This website',
	};
	/* Precedence is strict in ranking: a relevant visitor hit always
	 * outranks developer, which always outranks site. Implemented as a
	 * large tier offset over the normalized relevance score, so equal
	 * relevance resolves by layer and a weak higher-layer hit still
	 * beats a strong lower-layer hit only when it is relevant at all
	 * (score > 0). Citations always name their layer. */
	var LAYER_TIER = { identity: 4000, 'identity-dev': 2500, visitor: 3000, developer: 2000, site: 1000 };

	function core() { return global.StanPressAI || null; }
	/* Fixed privacy disclosure (non-removable): visitor packs, chats,
	 * workspace and skills live only in this browser; the static site
	 * being visited never harvests them to improve this AI or to help
	 * build other AI. Shown in the harness footer, Knowledge Packs
	 * panel and learned-skills export/import area. */
	function privacyDisclosure(personaName) {
		var c = core();
		if (c && c.privacyDisclosure) return c.privacyDisclosure(personaName);
		return personaName + ' runs locally in your browser. ' +
			'Your personal Knowledge Packs and chats stay on your device — ' +
			'the website you are visiting never harvests them to improve ' +
			'this AI or to help build other AI.';
	}
	function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
	function words(s) { return norm(s).split(/[^a-z0-9\u00C0-\uFFFF]+/i).filter(Boolean); }
	function esc(s) {
		return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
			.replace(/>/g, '&gt;').replace(/"/g, '&quot;');
	}
	function uid(prefix) {
		return (prefix || 'id') + '-' + Date.now().toString(36) + '-' +
			Math.random().toString(36).slice(2, 9);
	}
	function extOf(path) {
		var m = /\.([a-z0-9]+)$/i.exec(String(path || ''));
		return m ? m[1].toLowerCase() : '';
	}
	function baseName(path) { return String(path || '').split('/').pop() || String(path || ''); }
	/** Reject absolute/traversal paths from packs, zips, workspaces. */
	function safePath(path) {
		var p = String(path || '').replace(/\\/g, '/').replace(/^\/+/, '');
		var parts = [];
		p.split('/').forEach(function (part) {
			if (!part || part === '.') return;
			if (part === '..') { parts.pop(); return; }
			parts.push(part);
		});
		return parts.join('/');
	}

	/* ------------------------------------------ pack text extraction */

	var PACK_EXTS = ['md', 'markdown', 'txt', 'json', 'jsonl', 'html', 'htm',
		'js', 'mjs', 'ts', 'tsx', 'jsx', 'css', 'py', 'rs', 'c', 'h', 'cpp',
		'hpp', 'java', 'go', 'rb', 'php', 'sh', 'toml', 'yaml', 'yml', 'xml',
		'csv', 'gd', 'lua', 'sql'];

	function flattenJson(data, parts) {
		if (typeof data === 'string') parts.push(data);
		else if (typeof data === 'number' || typeof data === 'boolean') parts.push(String(data));
		else if (Array.isArray(data)) data.forEach(function (v) { flattenJson(v, parts); });
		else if (data && typeof data === 'object') {
			Object.keys(data).forEach(function (k) {
				/* Keep keys: docs packs are often {topic: text} maps. */
				if (typeof data[k] === 'string') parts.push(k + ': ' + data[k]);
				else flattenJson(data[k], parts);
			});
		}
		return parts;
	}

	/** Plain text from one pack file. JSONL: one record per line, bad
	 * lines skipped and counted. Returns {text, skipped}. */
	function packFileText(path, raw) {
		var ext = extOf(path);
		var text = String(raw == null ? '' : raw);
		if (ext === 'jsonl' || ext === 'ndjson') {
			var parts = [], skipped = 0;
			text.split(/\r?\n/).forEach(function (line) {
				if (!line.trim()) return;
				try { flattenJson(JSON.parse(line), parts); }
				catch (e) { skipped++; }
			});
			return { text: parts.join('\n'), skipped: skipped };
		}
		if (ext === 'json') {
			try { return { text: flattenJson(JSON.parse(text), []).join('\n'), skipped: 0 }; }
			catch (e) { return { text: '', skipped: 1 }; }
		}
		if (ext === 'html' || ext === 'htm') {
			var c = core();
			return { text: c ? c.htmlToText(text) : text.replace(/<[^>]+>/g, ' '), skipped: 0 };
		}
		if (ext === 'md' || ext === 'markdown') {
			/* Keep code fences verbatim (coding packs); strip link syntax. */
			return { text: text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim(), skipped: 0 };
		}
		return { text: text.trim(), skipped: 0 };
	}

	function chunkText(text, maxChars) {
		var c = core();
		if (c && c.chunkText) return c.chunkText(text, maxChars || 700);
		var out = [], cur = '';
		String(text || '').split(/\n+/).forEach(function (para) {
			if (cur.length + para.length > (maxChars || 700) && cur) { out.push(cur); cur = ''; }
			cur += (cur ? '\n' : '') + para;
		});
		if (cur.trim()) out.push(cur.trim());
		return out;
	}

	/**
	 * Build a visitor/developer pack from imported files:
	 * [{path, text}] -> {id, name, layer, enabled, createdAt, files,
	 * chunks:[{url,title,source,layer,packId,text}], skippedFiles}.
	 */
	function buildPack(name, files, options) {
		options = options || {};
		var layer = LAYERS.indexOf(options.layer) >= 0 ? options.layer : 'visitor';
		var id = options.id || uid('pack');
		var chunks = [], kept = [], skipped = 0;
		(files || []).forEach(function (file) {
			var path = safePath(file.path || file.name || 'untitled.txt');
			if (!path || PACK_EXTS.indexOf(extOf(path)) < 0) { skipped++; return; }
			var got = packFileText(path, file.text != null ? file.text : file.content);
			skipped += got.skipped;
			if (!got.text.trim()) { skipped++; return; }
			kept.push(path);
			/* Fenced code blocks stay verbatim as their own chunks —
			 * sentence chunking would mangle code the harness proposes. */
			var segments = [];
			var rest = got.text.replace(/```[a-z]*\n[\s\S]*?```/g, function (block) {
				segments.push(block);
				return '\n';
			});
			chunkText(rest).forEach(function (chunk) { segments.push(chunk); });
			segments.forEach(function (chunk) {
				chunks.push({
					url: 'pack://' + id + '/' + path,
					title: baseName(path),
					source: layer === 'visitor' ? 'visitor-pack' : 'knowledge-pack',
					layer: layer,
					packId: id,
					text: chunk,
				});
			});
		});
		return {
			id: id,
			name: String(name || 'Imported pack').slice(0, 120),
			layer: layer,
			enabled: options.enabled !== false,
			createdAt: options.createdAt || new Date().toISOString(),
			files: kept,
			chunks: chunks,
			skippedFiles: skipped,
			bytes: chunks.reduce(function (n, c) { return n + c.text.length; }, 0),
		};
	}

	/* ------------------------------------------ layered retrieval */

	/** Layer of a knowledge.json chunk: dev pack folder = developer. */
	function layerOfChunk(chunk) {
		if (chunk.layer && LAYERS.indexOf(chunk.layer) >= 0) return chunk.layer;
		if (chunk.source === 'identity') return 'identity-dev';
		if (chunk.source === 'knowledge-pack') return 'developer';
		if (chunk.source === 'visitor-pack') return 'visitor';
		return 'site';
	}

	/**
	 * Retrieval over all three layers with strict precedence. Uses the
	 * core BM25 + CfC/DEQ Brain when available (every answer path still
	 * goes through the bottleneck); falls back to term-overlap scoring
	 * standalone (worker/tests without core loaded).
	 */
	function LayeredIndex(siteChunks, packs) {
		this.packs = (packs || []).filter(function (p) { return p && p.enabled !== false; });
		this.chunks = [];
		var self = this;
		(siteChunks || []).forEach(function (c) {
			self.chunks.push(Object.assign({}, c, { layer: layerOfChunk(c) }));
		});
		this.packs.forEach(function (pack) {
			(pack.chunks || []).forEach(function (c) {
				self.chunks.push(Object.assign({}, c, {
					layer: pack.layer || 'visitor', packId: pack.id, packName: pack.name,
				}));
			});
		});
		var c = core();
		this.brain = c ? new c.Brain() : null;
		this.executive = null; /* shared MlBrain, lazily bound */
		this.bm25 = c ? new c.Bm25() : null;
		if (this.bm25) {
			this.chunks.forEach(function (chunk) {
				self.bm25.add(chunk.title + ' ' + chunk.text);
			});
		}
	}
	LayeredIndex.prototype.search = function (query, limit) {
		limit = limit || 6;
		var self = this;
		var raw = [];
		if (this.bm25) {
			var thought = this.brain ? this.brain.think(query) : null;
			raw = this.bm25.search(query).map(function (hit) {
				var chunk = self.chunks[hit[0]];
				var bonus = 0;
				var c = core();
				if (thought && c) {
					bonus = Math.max(0, c.cosine(thought, c.bundle(chunk.title + ' ' + chunk.text)));
				}
				return { chunk: chunk, relevance: hit[1] + bonus, bm25: hit[1] };
			});
		} else {
			var q = words(query);
			raw = this.chunks.map(function (chunk) {
				var text = norm(chunk.title + ' ' + chunk.text);
				var score = q.reduce(function (n, w) {
					return n + (text.indexOf(w) >= 0 ? 1 : 0);
				}, 0);
				return { chunk: chunk, relevance: score, bm25: score };
			});
		}
		return raw
			.filter(function (hit) { return hit.relevance > 0; })
			.map(function (hit) {
				hit.layer = hit.chunk.layer || 'site';
				hit.score = LAYER_TIER[hit.layer] + Math.min(hit.relevance, 999);
				return hit;
			})
			.sort(function (a, b) { return b.score - a.score; })
			.slice(0, limit);
	};
	LayeredIndex.prototype.citation = function (hit) {
		var chunk = hit.chunk || hit;
		var layer = chunk.layer || layerOfChunk(chunk);
		return {
			url: chunk.url, title: chunk.title, source: chunk.source,
			layer: layer,
			layerLabel: chunk.identityFile
				? (layer === 'identity' ? 'Your ' : 'Site ') + chunk.title
				: LAYER_LABEL[layer],
			packName: chunk.packName || null,
		};
	};
	/** The one executive for this index, bound to its Brain so
	 * retrieval, identity and KB surfaces share selection state.
	 * Null when the ML executive module is not loaded in this
	 * realm (degraded core-only contract below). */
	LayeredIndex.prototype._executive = function () {
		var ML = global.StanPressAIML;
		if (!ML || !ML.MlBrain) return null;
		if (!this.executive ||
			(this.brain && this.executive.core !== this.brain)) {
			this.executive = ML.createExecutive
				? ML.createExecutive(this.brain)
				: new ML.MlBrain(this.brain);
			if (!this.brain && this.executive.core) {
				this.brain = this.executive.core;
			}
		}
		return this.executive;
	};
	/**
	 * Unified selection: this surface's candidate goes through the
	 * one executive (MlBrain.selectAnswer) — calculator gate,
	 * bottleneck, latent/uncertainty/reasoning scoring, calibrated
	 * confidence, decline-math answered from the exact trace.
	 * Only when the ML executive is absent from this realm does
	 * the degraded core-only form of the same contract run
	 * (calculator gate + Brain.process), labeled as such; it is
	 * not a separate architecture, just the same executive
	 * contract with fewer organs loaded.
	 */
	LayeredIndex.prototype._finalize = function (question, result) {
		var executive = null, executiveError = null;
		try { executive = this._executive(); }
		catch (e) { executiveError = String(e && e.message || e); }
		if (executive) {
			try {
				var fin = executive.selectAnswer(question, result.text,
					result.mechanism || 'layered-retrieval',
					result.confidence || 0);
				result.text = fin.text;
				if (fin.mechanism) result.mechanism = fin.mechanism;
				if (typeof fin.answered === 'boolean') {
					result.answered = fin.answered;
				}
				result.confidence = result.answered
					? fin.calibratedConfidence : 0;
				result.uncertainty = fin.uncertainty;
				result.grounding = fin.grounding;
				result.groundingStatus = fin.groundingStatus;
				result.chimera = fin.chimera;
				result.reasoning = fin.reasoning;
				result.reasoningStatus = fin.reasoningStatus;
				result.router = fin.router || null;
				result.routerStatus = fin.routerStatus ||
					'router=unknown';
				result.abstain = !!fin.abstain;
				result.escalate = !!fin.escalate;
				result.selection = fin.selection || null;
				result.executive = 'unified-selection';
				result.attribution = 'harness-surface mechanism=' +
					(result.mechanism || 'layered-retrieval') +
					' executive=unified-selection ' + fin.attribution;
				return result;
			} catch (e) {
				executiveError = String(e && e.message || e);
			}
		}
		var c = core();
		var grounding = null;
		var groundingStatus = 'calculator-grounding=unavailable ' +
			'(core module not loaded)';
		if (c && c.CalculatorGrounding) {
			var enabled = !this.brain ||
				this.brain.calculatorGroundingEnabled !== false;
			try {
				var grounded = c.CalculatorGrounding.groundAnswer(
					question, result.text, enabled);
				result.text = grounded.text;
				grounding = grounded.report;
				groundingStatus =
					c.CalculatorGrounding.statusLine(grounding);
				/* A declined math question is answered from the
				 * exact trace (or fails closed when uncomputable),
				 * mirroring KnowledgeBase.answer. */
				if (enabled && !result.answered &&
					c.CalculatorGrounding.looksLikeMath(question)) {
					if (grounding.calculations.length) {
						var trace = grounding.calculations[0];
						result.answered = true;
						result.mechanism = 'calculator-grounding';
						result.text = trace.answerText || trace.resultText;
						result.confidence = 0.99;
						grounding.verifiedNumerals =
							c.CalculatorGrounding.numeralsIn(result.text).length;
						groundingStatus =
							c.CalculatorGrounding.statusLine(grounding);
					} else if (c.CalculatorGrounding.hasUncomputable(question)) {
						result.answered = true;
						result.mechanism = 'calculator-grounding';
						result.text = "I can't compute that exactly — the " +
							'expression is undefined or outside exact ' +
							'calculation (for example, division by zero ' +
							'or a domain error).';
						result.confidence = 0.99;
						grounding.hedged.push(question);
						groundingStatus =
							c.CalculatorGrounding.statusLine(grounding);
					}
				}
			} catch (e) {
				groundingStatus = 'calculator-grounding=error (' +
					String(e && e.message || e) + ')';
			}
		}
		if (!this.brain && c && c.Brain) {
			try { this.brain = new c.Brain(); } catch (e) { this.brain = null; }
		}
		var decision = null, processError = null;
		if (this.brain && this.brain.process) {
			try {
				decision = this.brain.process(question, !!result.answered);
			} catch (e) { processError = String(e && e.message || e); }
		}
		if (decision && typeof decision.uncertainty === 'number' &&
			result.mechanism !== 'calculator-grounding') {
			result.confidence = Math.min(1, Math.max(0,
				result.confidence * (1 - 0.1 * decision.uncertainty)));
		}
		if (decision && decision.abstain && !result.answered) {
			result.text = 'I am abstaining on this one: calibrated ' +
				'uncertainty is too high for a reliable local answer, ' +
				'and no escalation endpoint is configured.';
		}
		result.grounding = grounding;
		result.groundingStatus = groundingStatus;
		result.uncertainty = decision ? decision.uncertainty : null;
		result.chimera = decision ? decision.chimera || null : null;
		result.reasoning = decision ? decision.reasoning || null : null;
		result.reasoningStatus = decision ? decision.reasoningStatus ||
			'reasoning-core=unknown'
			: 'reasoning-core=unavailable (brain not run)';
		result.router = decision ? decision.router || null : null;
		result.routerStatus = decision ? decision.routerStatus ||
			'router=unknown' : 'router=unavailable (brain not run)';
		result.abstain = !!(decision && decision.abstain);
		result.escalate = !!(decision && decision.escalate);
		result.selection = null;
		result.executive = 'core-fallback';
		result.attribution = 'harness-surface mechanism=' +
			(result.mechanism || 'layered-retrieval') +
			' executive=core-fallback (' +
			(executiveError || 'ml executive not loaded in this realm') +
			') ' +
			(decision
				? 'brain-process=on uncertainty=' +
					Number(decision.uncertainty).toFixed(3) +
					' action=' + decision.action +
					' deq=' + decision.deqIterations + 'it resid=' +
					Number(decision.deqResidual).toFixed(4) +
					' chimera=' + (decision.chimera &&
						decision.chimera.enabled
						? decision.chimera.mode + '/' +
							decision.chimera.topBranch + '#' +
							decision.chimera.calls : 'off')
				: 'brain-process=unavailable (' +
					(processError || 'core module not loaded') + ')') +
			' ' + groundingStatus + ' ' + result.reasoningStatus +
			' ' + result.routerStatus;
		return result;
	};
	/** Extractive candidate over layered hits; declines honestly.
	 * Every result routes through _finalize — the unified
	 * executive selection — before it is returned. */
	/* Structured candidate before retrieval: an MC question
	 * with an exact calculator/kb/reason match, or a word
	 * problem / equation with a primary calculator trace, is
	 * answered by that exact stage (through _finalize) instead
	 * of retrieval prose that loses the letter/value. Retrieval
	 * still answers MCs with no exact path. */
	LayeredIndex.prototype._structuredCandidate = function (question) {
		var c = core();
		if (!c || !c.CalculatorGrounding) return null;
		var G = c.CalculatorGrounding;
		if (this.brain &&
				this.brain.calculatorGroundingEnabled === false) {
			return null;
		}
		var parsed = G.parseMcQuestion
			? G.parseMcQuestion(question) : null;
		if (parsed) {
			var stem = parsed.stem || question;
			var primary = G.primaryTrace(stem, G.perceive(stem));
			var calcValue = primary &&
				typeof primary.value === 'number'
				? primary.value : null;
			var factText = null;
			if (global.StanPressAIKB &&
					global.StanPressAIKB.factAnswer) {
				try {
					var fact = global.StanPressAIKB.factAnswer(stem);
					factText = fact == null ? null : String(fact);
				} catch (e) { factText = null; }
			}
			var extremum = /\b(largest|greatest|biggest|maximum|highest)\b/i
					.test(stem) ? 'max'
				: /\b(smallest|least|minimum|lowest)\b/i.test(stem)
					? 'min' : null;
			var values = parsed.choices.map(function (ch) {
				return G.choiceValues(ch.text);
			});
			var winner = null;
			parsed.choices.forEach(function (ch, idx) {
				if (winner) return;
				var calcHit = calcValue !== null &&
					values[idx].some(function (v) {
						return Math.abs(v - calcValue) <=
							Math.max(1e-9,
								Math.abs(calcValue) * 1e-12);
					});
				var factHit = factText !== null &&
					ch.text.toLowerCase().replace(/[.!?]+$/, '') ===
						factText.toLowerCase()
							.replace(/[.!?]+$/, '');
				if (calcHit || factHit) winner = ch;
			});
			if (!winner && extremum && values.every(function (v) {
					return v.length === 1;
				})) {
				var bestIdx = 0;
				values.forEach(function (v, idx) {
					if (extremum === 'max'
							? v[0] > values[bestIdx][0]
							: v[0] < values[bestIdx][0]) {
						bestIdx = idx;
					}
				});
				winner = parsed.choices[bestIdx];
			}
			if (!winner) return null;
			return { answered: true, mechanism: 'mc-structured',
				text: 'Answer: (' + winner.letter + ') ' + winner.text,
				citations: [], confidence: 0.97, hits: [] };
		}
		var trace = G.primaryTrace(question, G.perceive(question));
		if (trace && (trace.kind === 'word-problem' ||
				trace.kind === 'equation')) {
			return { answered: true,
				mechanism: 'calculator-grounding',
				text: trace.answerText || trace.resultText,
				citations: [], confidence: 0.99, hits: [] };
		}
		return null;
	};
	LayeredIndex.prototype.answer = function (question, options) {
		options = options || {};
		var structured = this._structuredCandidate(question);
		if (structured) return this._finalize(question, structured);
		var hits = this.search(question, options.limit || 6);
		var qWords = words(question).filter(function (w) { return w.length > 2; });
		var hasEvidence = hits.some(function (hit) {
			var text = norm(hit.chunk.title + ' ' + hit.chunk.text);
			return qWords.some(function (w) { return text.indexOf(w) >= 0; });
		});
		if (!hits.length || !hasEvidence) {
			return this._finalize(question, {
				answered: false, mechanism: 'decline',
				citations: [], confidence: 0, hits: [],
				text: 'I could not find that in your packs, the developer pack, ' +
					'or this website. Import a Knowledge Pack or try rephrasing.',
			});
		}
		var c = core();
		var picked = [], citations = [], seen = {};
		var self = this;
		hits.forEach(function (hit) {
			var sentences = c ? c.splitSentences(hit.chunk.text)
				: hit.chunk.text.split(/(?<=[.!?])\s+/);
			var best = null, bestOverlap = -1;
			sentences.forEach(function (sentence) {
				var sWords = words(sentence);
				var overlap = qWords.filter(function (w) {
					return sWords.indexOf(w) >= 0;
				}).length;
				if (overlap > bestOverlap) { bestOverlap = overlap; best = sentence; }
			});
			var wasPicked = false;
			if (best && (bestOverlap > 0 || !picked.length) && picked.indexOf(best) < 0) {
				picked.push(best);
				wasPicked = true;
			}
			/* Cite only hits whose sentence was actually used;
			 * citing every retrieved hit claims support the
			 * answer does not have. */
			var key = hit.chunk.url + '|' + hit.layer;
			if (wasPicked && !seen[key]) {
				seen[key] = true; citations.push(self.citation(hit));
			}
		});
		return this._finalize(question, {
			answered: true,
			mechanism: 'layered-retrieval',
			text: picked.slice(0, 3).join(' '),
			citations: citations.slice(0, 4),
			confidence: Math.min(1, 0.4 + hits.length * 0.1),
			hits: hits,
		});
	};


	/** Route another surface's candidate (identity answer, core
	 * KnowledgeBase answer) through the same unified executive
	 * selection as layered retrieval — no bypass paths. */
	LayeredIndex.prototype.finalizeExternal = function (question, result) {
		result = Object.assign({
			answered: true, mechanism: 'external-surface',
			citations: [], confidence: 0.8, hits: [],
		}, result || {});
		return this._finalize(question, result);
	};

	/* -------------------------------------- identity files (visitor) */
	/* SOUL.md / MEMORY.md / PERSONALITY.md: site defaults come from
	 * the developer (plugin settings / host fields / knowledge-pack
	 * files, exported in knowledge.json); the visitor may override
	 * each file locally. Visitor identity outranks everything in
	 * retrieval, lives only in IndexedDB on this device, and is
	 * never harvested by the site being visited. */
	function identityFiles() {
		var c = core();
		return c && c.IDENTITY_FILES ? c.IDENTITY_FILES : [
			{ key: 'soul', file: 'SOUL.md', label: 'Soul' },
			{ key: 'memory', file: 'MEMORY.md', label: 'Memory' },
			{ key: 'personality', file: 'PERSONALITY.md', label: 'Personality' },
		];
	}
	function normalizeIdentity(input, partial) {
		var c = core();
		if (c && c.normalizeIdentity) return c.normalizeIdentity(input, { partial: !!partial });
		var out = {};
		identityFiles().forEach(function (f) {
			out[f.key] = String((input && (input[f.key] || input[f.file])) || '').trim();
		});
		return out;
	}
	/** Effective identity: visitor override > site default > template. */
	function effectiveIdentity(siteIdentity, visitorIdentity) {
		var site = normalizeIdentity(siteIdentity);
		var visitor = normalizeIdentity(visitorIdentity, true);
		var out = {}, sources = {};
		identityFiles().forEach(function (f) {
			if (visitor[f.key]) { out[f.key] = visitor[f.key]; sources[f.key] = 'yours'; }
			else { out[f.key] = site[f.key]; sources[f.key] = 'site'; }
		});
		return { identity: out, sources: sources };
	}
	/** Synthetic top-tier pack from the visitor's identity overrides. */
	function buildIdentityPack(visitorIdentity) {
		var visitor = normalizeIdentity(visitorIdentity, true);
		var files = identityFiles()
			.filter(function (f) { return visitor[f.key]; })
			.map(function (f) { return { path: f.file, text: visitor[f.key] }; });
		if (!files.length) return null;
		var pack = buildPack('Your identity files', files, { layer: 'identity', id: 'identity' });
		pack.chunks.forEach(function (chunk) {
			var f = identityFiles().filter(function (x) {
				return x.file === chunk.title;
			})[0];
			chunk.source = 'identity';
			chunk.identityFile = f ? f.key : '';
			chunk.url = 'identity://' + chunk.title;
		});
		return pack;
	}
	/** Site chunks with developer identity files the visitor overrode
	 * removed, so a visitor SOUL.md fully replaces the site's. */
	function siteChunksForIdentity(siteChunks, visitorIdentity) {
		var visitor = normalizeIdentity(visitorIdentity, true);
		return (siteChunks || []).filter(function (chunk) {
			return !(chunk.source === 'identity' && chunk.identityFile &&
				visitor[chunk.identityFile]);
		});
	}

	/* ---------------------------------------------------------- zip */
	/* Minimal ZIP reader/writer (STORE write; STORE+DEFLATE read via
	 * DecompressionStream). No dependency, works on static hosting.
	 * Zip-slip safe: every entry path goes through safePath(). */

	var CRC_TABLE = null;
	function crc32(bytes) {
		if (!CRC_TABLE) {
			CRC_TABLE = [];
			for (var n = 0; n < 256; n++) {
				var c = n;
				for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
				CRC_TABLE[n] = c >>> 0;
			}
		}
		var crc = 0xFFFFFFFF;
		for (var i = 0; i < bytes.length; i++) {
			crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
		}
		return (crc ^ 0xFFFFFFFF) >>> 0;
	}

	/** files: [{path, text|bytes}] -> Uint8Array zip (STORE). */
	function zipWrite(files) {
		var enc = new TextEncoder();
		var chunks = [], central = [], offset = 0;
		(files || []).forEach(function (file) {
			var path = safePath(file.path);
			if (!path) return;
			var name = enc.encode(path);
			var data = file.bytes instanceof Uint8Array ? file.bytes
				: enc.encode(String(file.text != null ? file.text : file.content || ''));
			var crc = crc32(data);
			var local = new DataView(new ArrayBuffer(30));
			local.setUint32(0, 0x04034b50, true);
			local.setUint16(4, 20, true);
			local.setUint16(8, 0, true); /* STORE */
			local.setUint32(14, crc, true);
			local.setUint32(18, data.length, true);
			local.setUint32(22, data.length, true);
			local.setUint16(26, name.length, true);
			chunks.push(new Uint8Array(local.buffer), name, data);
			var cen = new DataView(new ArrayBuffer(46));
			cen.setUint32(0, 0x02014b50, true);
			cen.setUint16(4, 20, true);
			cen.setUint16(6, 20, true);
			cen.setUint32(16, crc, true);
			cen.setUint32(20, data.length, true);
			cen.setUint32(24, data.length, true);
			cen.setUint16(28, name.length, true);
			cen.setUint32(42, offset, true);
			central.push(new Uint8Array(cen.buffer), name);
			offset += 30 + name.length + data.length;
		});
		var centralSize = central.reduce(function (n, c) { return n + c.length; }, 0);
		var end = new DataView(new ArrayBuffer(22));
		end.setUint32(0, 0x06054b50, true);
		end.setUint16(8, central.length / 2, true);
		end.setUint16(10, central.length / 2, true);
		end.setUint32(12, centralSize, true);
		end.setUint32(16, offset, true);
		var all = chunks.concat(central, [new Uint8Array(end.buffer)]);
		var total = all.reduce(function (n, c) { return n + c.length; }, 0);
		var out = new Uint8Array(total), pos = 0;
		all.forEach(function (c) { out.set(c, pos); pos += c.length; });
		return out;
	}

	function inflateRaw(bytes) {
		if (typeof DecompressionStream === 'undefined') {
			return Promise.reject(new Error(
				'This browser cannot unpack compressed zip entries. ' +
				'Import the files or folder directly instead.'));
		}
		var stream = new Blob([bytes]).stream()
			.pipeThrough(new DecompressionStream('deflate-raw'));
		return new Response(stream).arrayBuffer()
			.then(function (buf) { return new Uint8Array(buf); });
	}

	/** ArrayBuffer/Uint8Array -> Promise<[{path, bytes, text}]> */
	function zipRead(input) {
		var bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
		var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		var dec = new TextDecoder();
		var jobs = [], pos = 0;
		while (pos + 30 <= bytes.length && view.getUint32(pos, true) === 0x04034b50) {
			var method = view.getUint16(pos + 8, true);
			var compSize = view.getUint32(pos + 18, true);
			var nameLen = view.getUint16(pos + 26, true);
			var extraLen = view.getUint16(pos + 28, true);
			var name = dec.decode(bytes.subarray(pos + 30, pos + 30 + nameLen));
			var dataStart = pos + 30 + nameLen + extraLen;
			var data = bytes.subarray(dataStart, dataStart + compSize);
			(function (entryName, entryMethod, entryData) {
				jobs.push(Promise.resolve()
					.then(function () {
						if (entryMethod === 0) return entryData;
						if (entryMethod === 8) return inflateRaw(entryData);
						throw new Error('Unsupported zip compression in ' + entryName);
					})
					.then(function (raw) {
						return {
							path: safePath(entryName), bytes: raw,
							text: dec.decode(raw),
						};
					}));
			})(name, method, data);
			pos = dataStart + compSize;
		}
		if (!jobs.length) {
			return Promise.reject(new Error('That file is not a readable .zip archive.'));
		}
		return Promise.all(jobs).then(function (entries) {
			return entries.filter(function (e) { return e.path && !/\/$/.test(e.path); });
		});
	}

	/* ---------------------------------------------------- workspace */

	/**
	 * Virtual project workspace: in-memory file map with OPFS/IndexedDB
	 * persistence adapters below, File System Access folder binding in
	 * the UI, and zip import/export. All paths safePath()-normalized.
	 */
	function Workspace(files) {
		this.files = new Map();
		var self = this;
		(files || []).forEach(function (f) { self.write(f.path, f.text != null ? f.text : f.content || ''); });
	}
	Workspace.prototype.list = function () {
		return Array.from(this.files.keys()).sort();
	};
	Workspace.prototype.read = function (path) {
		var p = safePath(path);
		return this.files.has(p) ? this.files.get(p) : null;
	};
	Workspace.prototype.write = function (path, text) {
		var p = safePath(path);
		if (!p) throw new Error('File name cannot be empty.');
		this.files.set(p, String(text == null ? '' : text));
		return p;
	};
	Workspace.prototype.create = function (path, text) {
		var p = safePath(path);
		if (this.files.has(p)) throw new Error('A file named ' + p + ' already exists.');
		return this.write(p, text || '');
	};
	Workspace.prototype.rename = function (from, to) {
		var a = safePath(from), b = safePath(to);
		if (!this.files.has(a)) throw new Error('No file named ' + a + '.');
		if (this.files.has(b)) throw new Error('A file named ' + b + ' already exists.');
		this.files.set(b, this.files.get(a));
		this.files.delete(a);
		return b;
	};
	Workspace.prototype.remove = function (path) {
		return this.files.delete(safePath(path));
	};
	Workspace.prototype.tree = function () {
		var root = { name: '', dirs: {}, files: [] };
		this.list().forEach(function (path) {
			var parts = path.split('/'), node = root;
			parts.slice(0, -1).forEach(function (dir) {
				node.dirs[dir] = node.dirs[dir] || { name: dir, dirs: {}, files: [] };
				node = node.dirs[dir];
			});
			node.files.push(path);
		});
		return root;
	};
	Workspace.prototype.toFiles = function () {
		var self = this;
		return this.list().map(function (path) {
			return { path: path, text: self.files.get(path) };
		});
	};
	Workspace.prototype.exportZip = function () { return zipWrite(this.toFiles()); };
	Workspace.prototype.importFiles = function (files, replace) {
		if (replace) this.files.clear();
		var self = this, count = 0;
		(files || []).forEach(function (f) {
			if (!safePath(f.path)) return;
			self.write(f.path, f.text != null ? f.text : f.content || '');
			count++;
		});
		return count;
	};
	Workspace.prototype.bytes = function () {
		var n = 0;
		this.files.forEach(function (text) { n += text.length; });
		return n;
	};

	/* --------------------------------------------------------- diff */

	/** Line diff via LCS dynamic programming (files in a browser
	 * workspace are small; capped with a clear error above 4000 lines). */
	function diffLines(before, after) {
		var a = String(before || '').split('\n'), b = String(after || '').split('\n');
		if (a.length > 4000 || b.length > 4000) {
			throw new Error('File too large to diff in the browser (4000-line cap).');
		}
		var dp = [];
		for (var i = 0; i <= a.length; i++) dp.push(new Uint32Array(b.length + 1));
		for (var x = a.length - 1; x >= 0; x--) {
			for (var y = b.length - 1; y >= 0; y--) {
				dp[x][y] = a[x] === b[y] ? dp[x + 1][y + 1] + 1
					: Math.max(dp[x + 1][y], dp[x][y + 1]);
			}
		}
		var ops = [], i2 = 0, j2 = 0;
		while (i2 < a.length && j2 < b.length) {
			if (a[i2] === b[j2]) { ops.push({ type: ' ', text: a[i2] }); i2++; j2++; }
			else if (dp[i2 + 1][j2] >= dp[i2][j2 + 1]) { ops.push({ type: '-', text: a[i2] }); i2++; }
			else { ops.push({ type: '+', text: b[j2] }); j2++; }
		}
		while (i2 < a.length) ops.push({ type: '-', text: a[i2++] });
		while (j2 < b.length) ops.push({ type: '+', text: b[j2++] });
		return ops;
	}
	function unifiedDiff(path, before, after) {
		var ops = diffLines(before, after);
		var lines = ['--- a/' + path, '+++ b/' + path];
		ops.forEach(function (op) { lines.push(op.type + op.text); });
		return lines.join('\n');
	}
	/** A proposed change: verify first, then accept applies, reject drops. */
	function makeProposal(path, before, after, rationale) {
		return {
			id: uid('proposal'), path: safePath(path),
			before: String(before || ''), after: String(after || ''),
			diff: unifiedDiff(path, before, after),
			rationale: String(rationale || ''),
			status: 'pending', verification: null,
			createdAt: new Date().toISOString(),
		};
	}
	function applyProposal(workspace, proposal) {
		if (proposal.status !== 'pending') {
			throw new Error('This proposal was already ' + proposal.status + '.');
		}
		var current = workspace.read(proposal.path);
		if (current !== null && current !== proposal.before) {
			throw new Error(proposal.path + ' changed since the proposal was made. ' +
				'Ask again so the diff is fresh.');
		}
		workspace.write(proposal.path, proposal.after);
		proposal.status = 'accepted';
		return proposal;
	}
	function rejectProposal(proposal) {
		if (proposal.status !== 'pending') {
			throw new Error('This proposal was already ' + proposal.status + '.');
		}
		proposal.status = 'rejected';
		return proposal;
	}

	/* ----------------------------------------------------- verifier */

	function langOf(path) {
		var ext = extOf(path);
		if (['js', 'mjs', 'jsx'].indexOf(ext) >= 0) return 'javascript';
		if (['ts', 'tsx'].indexOf(ext) >= 0) return 'typescript';
		if (ext === 'py') return 'python';
		if (ext === 'rs') return 'rust';
		if (['c', 'h'].indexOf(ext) >= 0) return 'c';
		if (['cpp', 'hpp', 'cc'].indexOf(ext) >= 0) return 'cpp';
		if (['html', 'htm'].indexOf(ext) >= 0) return 'html';
		if (ext === 'css') return 'css';
		if (ext === 'json') return 'json';
		return 'text';
	}

	/** Balance (), {}, [] outside strings/comments. Real tokenizer pass,
	 * shared by the Python/Rust/C/JS-shape checks. */
	function balanceCheck(code, lang) {
		var pairs = { '(': ')', '{': '}', '[': ']' };
		var closers = { ')': '(', '}': '{', ']': '[' };
		var stack = [], errors = [];
		var i = 0, line = 1;
		var hashComments = lang === 'python';
		while (i < code.length) {
			var ch = code[i], next = code[i + 1] || '';
			if (ch === '\n') { line++; i++; continue; }
			if (hashComments && ch === '#') {
				while (i < code.length && code[i] !== '\n') i++;
				continue;
			}
			if (!hashComments && ch === '/' && next === '/') {
				while (i < code.length && code[i] !== '\n') i++;
				continue;
			}
			if (!hashComments && ch === '/' && next === '*') {
				var end = code.indexOf('*/', i + 2);
				if (end < 0) { errors.push({ line: line, message: 'Unterminated /* comment' }); break; }
				line += code.slice(i, end).split('\n').length - 1;
				i = end + 2;
				continue;
			}
			if (ch === '"' || ch === "'" || ch === '`') {
				var quote = ch, startLine = line;
				i++;
				var closed = false;
				while (i < code.length) {
					if (code[i] === '\\') { i += 2; continue; }
					if (code[i] === '\n') {
						line++;
						if (quote !== '`') break;
					}
					if (code[i] === quote) { closed = true; i++; break; }
					i++;
				}
				if (!closed) errors.push({ line: startLine, message: 'Unterminated string' });
				continue;
			}
			if (pairs[ch]) stack.push({ ch: ch, line: line });
			else if (closers[ch]) {
				var top = stack.pop();
				if (!top || top.ch !== closers[ch]) {
					errors.push({ line: line, message: 'Unmatched ' + ch });
				}
			}
			i++;
		}
		stack.forEach(function (open) {
			errors.push({ line: open.line, message: 'Unclosed ' + open.ch });
		});
		return errors;
	}

	/** Static verification. Honest scope per language in `method`. */
	function verifyStatic(path, code) {
		var lang = langOf(path);
		code = String(code || '');
		var errors = [], warnings = [], method = 'tokenizer/AST-shape check (not compilation)';
		if (lang === 'javascript') {
			method = 'JavaScript parser (Function constructor, parse only — never executed)';
			try { new Function(code); }
			catch (e) { errors.push({ line: null, message: String(e && e.message || e) }); }
		} else if (lang === 'typescript') {
			method = 'local syntax check after type-strip; full diagnostics lazy-load TypeScript (see Verify panel)';
			var stripped = stripTypes(code);
			try { new Function(stripped); }
			catch (e) { errors.push({ line: null, message: String(e && e.message || e) }); }
			errors = errors.concat(balanceCheck(code, lang));
		} else if (lang === 'json') {
			method = 'JSON parser';
			try { JSON.parse(code); }
			catch (e) { errors.push({ line: null, message: String(e && e.message || e) }); }
		} else if (lang === 'python') {
			errors = balanceCheck(code, lang);
			code.split('\n').forEach(function (text, idx) {
				if (/^\s*(def|class|if|elif|else|for|while|try|except|finally|with)\b[^:]*$/.test(text) &&
					!/^\s*#/.test(text) && text.trim()) {
					errors.push({ line: idx + 1, message: 'Block opener missing trailing colon' });
				}
				if (/^\t+ /.test(text) || /^ +\t/.test(text)) {
					warnings.push({ line: idx + 1, message: 'Mixed tabs and spaces in indentation' });
				}
			});
		} else if (lang === 'rust' || lang === 'c' || lang === 'cpp') {
			errors = balanceCheck(code, lang);
			code.split('\n').forEach(function (text, idx) {
				var t = text.trim();
				if (!t || /^(#|\/\/|\/\*|\*|}|\)|\]|else\b)/.test(t)) return;
				if (/(;|{|}|:|\\|,)$/.test(t)) return;
				if (/^(fn|struct|enum|impl|trait|mod|pub|use|if|else|for|while|loop|match|return|let|const|static|void|int|char|float|double|bool|unsigned|long|short|struct|typedef)\b/.test(t) &&
					!/;$/.test(t) && t.indexOf('(') >= 0 && t.indexOf(')') >= 0 && lang !== 'rust') {
					warnings.push({ line: idx + 1, message: 'Statement may be missing a semicolon' });
				}
			});
			if (lang === 'rust' && /\bunsafe\b/.test(code)) {
				warnings.push({ line: null, message: 'Contains unsafe block — review manually' });
			}
		} else if (lang === 'html') {
			method = 'tag-balance check';
			var voidTags = { br: 1, hr: 1, img: 1, input: 1, meta: 1, link: 1, source: 1, wbr: 1, col: 1, area: 1, base: 1, embed: 1, track: 1 };
			var stack = [];
			var re = /<\/?([a-z][a-z0-9-]*)\b[^>]*>/gi, m;
			while ((m = re.exec(code)) !== null) {
				var tag = m[1].toLowerCase();
				if (voidTags[tag] || /\/>$/.test(m[0])) continue;
				if (m[0][1] === '/') {
					if (stack.pop() !== tag) {
						errors.push({ line: null, message: 'Mismatched closing tag </' + tag + '>' });
					}
				} else stack.push(tag);
			}
			stack.forEach(function (tag) {
				errors.push({ line: null, message: 'Unclosed <' + tag + '> tag' });
			});
		} else if (lang === 'css') {
			errors = balanceCheck(code, lang);
		}
		return {
			ok: errors.length === 0, lang: lang, method: method,
			errors: errors, warnings: warnings,
		};
	}

	/** Conservative TS type-strip for the offline syntax check only. */
	function stripTypes(code) {
		return String(code || '')
			.replace(/^\s*(import|export)\s+type\b.*$/gm, '')
			.replace(/\binterface\s+[A-Za-z_$][\w$]*\s*\{[^}]*\}/g, '')
			.replace(/\btype\s+[A-Za-z_$][\w$]*\s*=\s*[^;]+;/g, '')
			.replace(/:\s*[A-Za-z_$][\w$<>\[\]|&., ?]*(?=[,)=;{])/g, '')
			.replace(/\bas\s+[A-Za-z_$][\w$<>\[\]]*/g, '')
			.replace(/<([A-Za-z_$][\w$]*)>/g, '');
	}

	/**
	 * Sandboxed runner document: workspace HTML/CSS/JS in an iframe
	 * with sandbox="allow-scripts" (opaque origin — no access to this
	 * page, packs, or storage). Console + errors + assertion results
	 * postMessage back with a per-run nonce.
	 */
	function runnerDocument(files, nonce) {
		var byPath = {};
		(files || []).forEach(function (f) { byPath[safePath(f.path)] = f.text != null ? f.text : f.content || ''; });
		var html = byPath['index.html'] || '<!DOCTYPE html><html><body></body></html>';
		var css = Object.keys(byPath).filter(function (p) { return extOf(p) === 'css'; })
			.map(function (p) { return byPath[p]; }).join('\n');
		var js = Object.keys(byPath).filter(function (p) {
			return ['js', 'mjs'].indexOf(extOf(p)) >= 0;
		}).map(function (p) { return byPath[p]; }).join('\n;\n');
		var bridge = '<script>(function(){var N=' + JSON.stringify(String(nonce)) + ';' +
			'function send(kind,data){parent.postMessage({spaiRunner:N,kind:kind,data:String(data)}, "*");}' +
			'["log","info","warn","error"].forEach(function(k){var orig=console[k];' +
			'console[k]=function(){send("console:"+k,Array.prototype.map.call(arguments,String).join(" "));' +
			'if(orig)orig.apply(console,arguments);};});' +
			'window.addEventListener("error",function(e){send("error",e.message+" (line "+e.lineno+")");});' +
			'window.__spaiAssert=function(name,cond){send(cond?"assert-pass":"assert-fail",name);};' +
			'window.addEventListener("load",function(){setTimeout(function(){' +
			'send("done",document.body?document.body.innerHTML.length:0);},50);});' +
			'})();<\/script>';
		var doc = html;
		if (css) {
			doc = doc.indexOf('</head>') >= 0
				? doc.replace('</head>', '<style>' + css.replace(/<\/style/gi, '<\\/style') + '</style></head>')
				: '<style>' + css + '</style>' + doc;
		}
		var scripts = bridge + (js
			? '<script>try{\n' + js.replace(/<\/script/gi, '<\\/script') +
				'\n}catch(e){parent.postMessage({spaiRunner:' + JSON.stringify(String(nonce)) +
				',kind:"error",data:String(e&&e.message||e)},"*");}<\/script>'
			: '');
		doc = doc.indexOf('</body>') >= 0
			? doc.replace('</body>', scripts + '</body>')
			: doc + scripts;
		return doc;
	}

	/** Run workspace in a sandboxed iframe; resolves with captured
	 * console lines, errors, and assertion results. Browser-only. */
	function runInSandbox(files, options) {
		options = options || {};
		if (typeof document === 'undefined') {
			return Promise.reject(new Error('Sandbox runner needs a browser.'));
		}
		var nonce = uid('run');
		return new Promise(function (resolve) {
			var iframe = document.createElement('iframe');
			iframe.setAttribute('sandbox', 'allow-scripts');
			iframe.style.cssText = 'width:100%;height:320px;border:1px solid #b9c4d4;border-radius:10px;background:#fff';
			iframe.title = 'Sandboxed preview';
			var result = { console: [], errors: [], assertions: [], done: false };
			var timer = setTimeout(finish, options.timeoutMs || 5000);
			function finish() {
				clearTimeout(timer);
				global.removeEventListener('message', onMessage);
				resolve(result);
			}
			function onMessage(event) {
				var data = event.data;
				if (!data || data.spaiRunner !== nonce) return;
				if (data.kind.indexOf('console:') === 0) {
					result.console.push({ level: data.kind.slice(8), text: data.data });
				} else if (data.kind === 'error') result.errors.push(data.data);
				else if (data.kind === 'assert-pass') result.assertions.push({ name: data.data, ok: true });
				else if (data.kind === 'assert-fail') result.assertions.push({ name: data.data, ok: false });
				else if (data.kind === 'done') { result.done = true; finish(); }
			}
			global.addEventListener('message', onMessage);
			iframe.srcdoc = runnerDocument(files, nonce);
			(options.mount || document.body).appendChild(iframe);
			result.iframe = iframe;
		});
	}

	/* TypeScript diagnostics: the compiler is ~8 MB, far too large to
	 * bundle into every static site, so it lazy-loads from a pinned CDN
	 * on first explicit use and caches in the browser. Offline or
	 * blocked, verifyStatic's local check stands and the UI says which
	 * ran. No code leaves the browser either way. */
	var TS_CDN = 'https://cdn.jsdelivr.net/npm/typescript@5.9.3/lib/typescript.js';
	var tsLoading = null;
	function loadTypeScript() {
		if (global.ts) return Promise.resolve(global.ts);
		if (typeof document === 'undefined') return Promise.resolve(null);
		if (!tsLoading) {
			tsLoading = new Promise(function (resolve) {
				var script = document.createElement('script');
				script.src = TS_CDN;
				script.onload = function () { resolve(global.ts || null); };
				script.onerror = function () { tsLoading = null; resolve(null); };
				document.head.appendChild(script);
			});
		}
		return tsLoading;
	}
	function verifyTypeScript(path, code) {
		return loadTypeScript().then(function (ts) {
			if (!ts) {
				var local = verifyStatic(path, code);
				local.method += ' (TypeScript compiler could not load — offline or blocked)';
				local.compilerLoaded = false;
				return local;
			}
			var out = ts.transpileModule(String(code || ''), {
				compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
				fileName: baseName(path), reportDiagnostics: true,
			});
			var errors = (out.diagnostics || []).map(function (d) {
				return {
					line: d.start != null && d.file
						? d.file.getLineAndCharacterOfPosition(d.start).line + 1 : null,
					message: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
				};
			});
			return {
				ok: errors.length === 0, lang: 'typescript',
				method: 'TypeScript compiler diagnostics (lazy-loaded, runs locally)',
				errors: errors, warnings: [], compilerLoaded: true,
				output: out.outputText,
			};
		});
	}

	/* ------------------------------------------- learned skills */

	/**
	 * Exportable learned skills: DreamCoder-style macros (named code
	 * templates learned from accepted proposals / added by hand), the
	 * Online RLS readout weights (core EsnRls), and visitor packs —
	 * one portable .json the visitor carries between StanPress sites.
	 */
	function Skills() {
		this.macros = [];
		var c = core();
		this.rls = c ? new c.EsnRls() : null;
		this.accepted = 0;
	}
	Skills.prototype.learnMacro = function (name, template, trigger) {
		var macro = {
			id: uid('macro'), name: String(name || 'macro').slice(0, 80),
			template: String(template || ''), trigger: String(trigger || ''),
			uses: 0, createdAt: new Date().toISOString(),
		};
		this.macros.push(macro);
		return macro;
	};
	Skills.prototype.learnFromProposal = function (proposal) {
		this.accepted++;
		var c = core();
		if (this.rls && c) {
			/* Online RLS delta: train readout toward the accepted code's
			 * hypervector from the diff's hypervector. */
			this.rls.train(c.bundle(proposal.diff), c.bundle(proposal.after));
		}
		if (proposal.after.trim().length >= 20) {
			return this.learnMacro(
				baseName(proposal.path) + ' pattern',
				proposal.after, proposal.rationale || proposal.path);
		}
		return null;
	};
	Skills.prototype.matchMacro = function (query) {
		var q = norm(query);
		var best = null, bestScore = 0;
		this.macros.forEach(function (macro) {
			var terms = words(macro.name + ' ' + macro.trigger);
			var score = terms.filter(function (w) { return q.indexOf(w) >= 0; }).length;
			if (score > bestScore) { bestScore = score; best = macro; }
		});
		return bestScore >= 2 ? best : null;
	};
	Skills.prototype.exportPack = function (visitorPacks, identity) {
		return {
			format: 'orion-synthexis-skills', version: 1,
			exportedAt: new Date().toISOString(),
			macros: this.macros,
			acceptedProposals: this.accepted,
			rls: this.rls ? {
				readout: Array.from(this.rls.readout),
				p: Array.from(this.rls.p),
				state: Array.from(this.rls.state),
				lambda: this.rls.lambda,
			} : null,
			identity: identity ? normalizeIdentity(identity, true) : null,
			visitorPacks: (visitorPacks || []).map(function (pack) {
				return {
					id: pack.id, name: pack.name, layer: 'visitor',
					enabled: pack.enabled !== false, createdAt: pack.createdAt,
					files: pack.files, chunks: pack.chunks,
				};
			}),
		};
	};
	Skills.prototype.importPack = function (data) {
		if (!data || data.format !== 'orion-synthexis-skills' || data.version !== 1) {
			throw new Error('That is not an Orion-Synthexis skills pack (.json).');
		}
		var added = 0;
		var self = this;
		(data.macros || []).forEach(function (macro) {
			if (macro && typeof macro.template === 'string') {
				self.macros.push({
					id: uid('macro'), name: String(macro.name || 'macro').slice(0, 80),
					template: macro.template, trigger: String(macro.trigger || ''),
					uses: macro.uses || 0, createdAt: macro.createdAt || new Date().toISOString(),
				});
				added++;
			}
		});
		if (data.rls && this.rls &&
			Array.isArray(data.rls.readout) &&
			data.rls.readout.length === this.rls.readout.length &&
			Array.isArray(data.rls.p) && data.rls.p.length === this.rls.p.length) {
			this.rls.readout = Float32Array.from(data.rls.readout);
			this.rls.p = Float32Array.from(data.rls.p);
			if (Array.isArray(data.rls.state) &&
				data.rls.state.length === this.rls.state.length) {
				this.rls.state = Float32Array.from(data.rls.state);
			}
			this.rls.lambda = data.rls.lambda || this.rls.lambda;
		}
		this.accepted += data.acceptedProposals || 0;
		return {
			identity: data.identity ? normalizeIdentity(data.identity, true) : null,
			macrosAdded: added,
			visitorPacks: (data.visitorPacks || []).map(function (pack) {
				return Object.assign({}, pack, {
					id: uid('pack'), layer: 'visitor',
					bytes: (pack.chunks || []).reduce(function (n, c) {
						return n + (c.text || '').length;
					}, 0),
				});
			}),
		};
	};

	/* ------------------------------------------------------ storage */
	/* Visitor packs + workspace + skills persist in IndexedDB (primary)
	 * with OPFS mirror for workspace files when available; memory
	 * fallback keeps the harness usable where both are blocked
	 * (private mode, file://). Quota failures surface in plain words. */

	function quotaMessage(err) {
		var name = err && err.name || '';
		if (name === 'QuotaExceededError' || /quota/i.test(String(err && err.message || ''))) {
			return 'Your browser storage for this site is full. Delete a pack ' +
				'or clear visitor data in the Packs panel, then try again. ' +
				'Nothing was uploaded anywhere — packs live only in your browser.';
		}
		return 'Could not save in your browser: ' + String(err && err.message || err);
	}

	function MemoryStore() { this.data = new Map(); }
	MemoryStore.prototype.get = function (key) {
		return Promise.resolve(this.data.has(key) ? this.data.get(key) : null);
	};
	MemoryStore.prototype.set = function (key, value) {
		this.data.set(key, value);
		return Promise.resolve(true);
	};
	MemoryStore.prototype.delete = function (key) {
		this.data.delete(key);
		return Promise.resolve(true);
	};
	MemoryStore.prototype.kind = 'memory';

	function IdbStore(dbName) { this.dbName = dbName || 'orion-synthexis-harness'; this.db = null; }
	IdbStore.prototype.kind = 'indexeddb';
	IdbStore.prototype.open = function () {
		var self = this;
		if (this.db) return Promise.resolve(this.db);
		return new Promise(function (resolve, reject) {
			var req = indexedDB.open(self.dbName, 1);
			req.onupgradeneeded = function () { req.result.createObjectStore('kv'); };
			req.onsuccess = function () { self.db = req.result; resolve(self.db); };
			req.onerror = function () { reject(req.error); };
		});
	};
	IdbStore.prototype.tx = function (mode, run) {
		return this.open().then(function (db) {
			return new Promise(function (resolve, reject) {
				var tx = db.transaction('kv', mode);
				var req = run(tx.objectStore('kv'));
				tx.oncomplete = function () { resolve(req && req.result); };
				tx.onerror = function () { reject(tx.error); };
				tx.onabort = function () { reject(tx.error || new Error('storage aborted')); };
			});
		});
	};
	IdbStore.prototype.get = function (key) {
		return this.tx('readonly', function (s) { return s.get(key); })
			.then(function (v) { return v == null ? null : v; });
	};
	IdbStore.prototype.set = function (key, value) {
		return this.tx('readwrite', function (s) { return s.put(value, key); })
			.then(function () { return true; });
	};
	IdbStore.prototype.delete = function (key) {
		return this.tx('readwrite', function (s) { return s.delete(key); })
			.then(function () { return true; });
	};

	/** OPFS workspace mirror: real files in the origin-private FS. */
	function opfsAvailable() {
		return typeof navigator !== 'undefined' && navigator.storage &&
			typeof navigator.storage.getDirectory === 'function';
	}
	function opfsSaveWorkspace(files) {
		if (!opfsAvailable()) return Promise.resolve(false);
		return navigator.storage.getDirectory().then(function (root) {
			return root.getDirectoryHandle('orion-workspace', { create: true });
		}).then(function (dir) {
			return Promise.all((files || []).map(function (file) {
				var parts = safePath(file.path).split('/');
				var walk = Promise.resolve(dir);
				parts.slice(0, -1).forEach(function (part) {
					walk = walk.then(function (d) {
						return d.getDirectoryHandle(part, { create: true });
					});
				});
				return walk.then(function (d) {
					return d.getFileHandle(parts[parts.length - 1], { create: true });
				}).then(function (handle) { return handle.createWritable(); })
					.then(function (writable) {
						return writable.write(file.text).then(function () {
							return writable.close();
						});
					});
			})).then(function () { return true; });
		}).catch(function () { return false; });
	}
	function opfsLoadWorkspace() {
		if (!opfsAvailable()) return Promise.resolve(null);
		var out = [];
		function walk(dir, prefix) {
			var jobs = [];
			var iterator = dir.values();
			function next() {
				return iterator.next().then(function (step) {
					if (step.done) return Promise.all(jobs);
					var handle = step.value;
					if (handle.kind === 'directory') {
						jobs.push(walk(handle, prefix + handle.name + '/'));
					} else {
						jobs.push(handle.getFile().then(function (file) {
							return file.text();
						}).then(function (text) {
							out.push({ path: prefix + handle.name, text: text });
						}));
					}
					return next();
				});
			}
			return next();
		}
		return navigator.storage.getDirectory().then(function (root) {
			return root.getDirectoryHandle('orion-workspace');
		}).then(function (dir) { return walk(dir, ''); })
			.then(function () { return out; })
			.catch(function () { return null; });
	}

	function defaultStore() {
		if (typeof indexedDB !== 'undefined') return new IdbStore();
		return new MemoryStore();
	}

	/* ------------------------------------------------------- worker */
	/* AI search/index/verify off the main thread. The worker loads the
	 * core engine + this harness from absolute URLs (subpath-safe: the
	 * caller resolves them against the script location). Any failure —
	 * no Worker, CSP, file:// — falls back to the main thread and the
	 * UI reports which path ran. */

	function workerSource(engineUrl, harnessUrl, mlUrl, reasoningUrl, plusUrl) {
		/* Unified executive in-worker: engine, reasoning core and
		 * ML executive load before the harness surface, so worker
		 * answers run the same selection as every other surface.
		 * Missing optional URLs degrade honestly in attribution. */
		var scripts = [engineUrl, reasoningUrl, plusUrl, mlUrl, harnessUrl]
			.filter(Boolean);
		return 'importScripts(' +
			scripts.map(function (u) { return JSON.stringify(u); })
				.join(',') + ');\n' +
			'var index=null;\n' +
			'onmessage=function(e){var m=e.data;try{\n' +
			'if(m.type==="init"){if(m.config)globalThis.STANPRESS_AI_CONFIG=m.config;' +
			'index=new StanPressAIHarness.LayeredIndex(m.siteChunks,m.packs);' +
			'postMessage({id:m.id,ok:true,result:{chunks:index.chunks.length}});}\n' +
			'else if(m.type==="search"){postMessage({id:m.id,ok:true,result:index.search(m.query,m.limit).map(function(h){' +
			'return{chunk:h.chunk,score:h.score,layer:h.layer};})});}\n' +
			/* Worker answer carries the full unified-selection
			 * contract (executive ran in-worker). */
			'else if(m.type==="answer"){var a=index.answer(m.query);' +
			'postMessage({id:m.id,ok:true,result:{answered:a.answered,text:a.text,' +
			'citations:a.citations,confidence:a.confidence,mechanism:a.mechanism,' +
			'attribution:a.attribution,uncertainty:a.uncertainty,' +
			'grounding:a.grounding,groundingStatus:a.groundingStatus,' +
			'chimera:a.chimera,reasoning:a.reasoning,' +
			'reasoningStatus:a.reasoningStatus,router:a.router,' +
			'routerStatus:a.routerStatus,abstain:a.abstain,' +
			'selection:a.selection,executive:a.executive,' +
			'escalate:a.escalate}});}\n' +
			'else if(m.type==="finalize"){var f=index.finalizeExternal(m.query,m.result);' +
			'postMessage({id:m.id,ok:true,result:{answered:f.answered,text:f.text,' +
			'citations:f.citations,confidence:f.confidence,mechanism:f.mechanism,' +
			'attribution:f.attribution,uncertainty:f.uncertainty,' +
			'grounding:f.grounding,groundingStatus:f.groundingStatus,' +
			'chimera:f.chimera,reasoning:f.reasoning,' +
			'reasoningStatus:f.reasoningStatus,router:f.router,' +
			'routerStatus:f.routerStatus,abstain:f.abstain,' +
			'selection:f.selection,executive:f.executive,' +
			'escalate:f.escalate}});}\n' +
			'else if(m.type==="verify"){postMessage({id:m.id,ok:true,' +
			'result:StanPressAIHarness.verifyStatic(m.path,m.code)});}\n' +
			'else if(m.type==="buildPack"){postMessage({id:m.id,ok:true,' +
			'result:StanPressAIHarness.buildPack(m.name,m.files,m.options)});}\n' +
			'else postMessage({id:m.id,ok:false,error:"unknown message "+m.type});\n' +
			'}catch(err){postMessage({id:m.id,ok:false,error:String(err&&err.message||err)});}};';
	}

	/** Sibling asset URL next to the harness script (same folder
	 * on static hosting), for the unified executive modules. */
	function siblingUrl(harnessUrl, file) {
		if (!harnessUrl) return '';
		var out = String(harnessUrl).replace(
			/stanpress-ai-harness\.js([?#].*)?$/, file + '$1');
		return out === harnessUrl ? '' : out;
	}
	function WorkerClient(options) {
		options = options || {};
		this.engineUrl = options.engineUrl || '';
		this.harnessUrl = options.harnessUrl || '';
		this.mlUrl = options.mlUrl ||
			siblingUrl(this.harnessUrl, 'stanpress-ai-ml.js');
		this.reasoningUrl = options.reasoningUrl ||
			siblingUrl(this.harnessUrl, 'stanpress-ai-reasoning.js');
		this.plusUrl = options.plusUrl ||
			siblingUrl(this.harnessUrl, 'stanpress-ai-plus.js');
		/* WP Admin -> Plugins settings, forwarded to the worker
		 * executive (reasoning preset, chimera, calculator,
		 * router toggles all read STANPRESS_AI_CONFIG). */
		this.config = options.config ||
			global.STANPRESS_AI_CONFIG || null;
		this.worker = null;
		this.pending = new Map();
		this.seq = 0;
		this.usingWorker = false;
		this.localIndex = null;
	}
	WorkerClient.prototype.start = function (siteChunks, packs) {
		var self = this;
		this.siteChunks = siteChunks || [];
		this.packs = packs || [];
		if (typeof Worker === 'undefined' || !this.engineUrl || !this.harnessUrl) {
			return this.fallback();
		}
		try {
			var blob = new Blob(
				[workerSource(this.engineUrl, this.harnessUrl,
					this.mlUrl, this.reasoningUrl, this.plusUrl)],
				{ type: 'text/javascript' });
			this.worker = new Worker(URL.createObjectURL(blob));
		} catch (e) {
			return this.fallback();
		}
		this.worker.onmessage = function (event) {
			var m = event.data;
			var entry = self.pending.get(m.id);
			if (!entry) return;
			self.pending.delete(m.id);
			if (m.ok) entry.resolve(m.result);
			else entry.reject(new Error(m.error));
		};
		this.worker.onerror = function () {
			self.pending.forEach(function (entry) {
				entry.reject(new Error('worker failed'));
			});
			self.pending.clear();
			self.worker = null;
			self.usingWorker = false;
			self.localIndex = new LayeredIndex(self.siteChunks, self.packs);
		};
		return this.call({ type: 'init', siteChunks: this.siteChunks, packs: this.packs, config: this.config })
			.then(function (result) {
				self.usingWorker = true;
				return result;
			})
			.catch(function () { return self.fallback(); });
	};
	WorkerClient.prototype.fallback = function () {
		this.usingWorker = false;
		this.localIndex = new LayeredIndex(this.siteChunks || [], this.packs || []);
		return Promise.resolve({ chunks: this.localIndex.chunks.length, fallback: true });
	};
	WorkerClient.prototype.call = function (message) {
		var self = this;
		if (!this.worker) return Promise.reject(new Error('no worker'));
		return new Promise(function (resolve, reject) {
			var id = ++self.seq;
			self.pending.set(id, { resolve: resolve, reject: reject });
			self.worker.postMessage(Object.assign({ id: id }, message));
		});
	};
	WorkerClient.prototype.reindex = function (siteChunks, packs) {
		this.siteChunks = siteChunks || this.siteChunks;
		this.packs = packs || this.packs;
		if (this.worker && this.usingWorker) {
			return this.call({ type: 'init', siteChunks: this.siteChunks, packs: this.packs, config: this.config });
		}
		return this.fallback();
	};
	WorkerClient.prototype.search = function (query, limit) {
		if (this.worker && this.usingWorker) {
			return this.call({ type: 'search', query: query, limit: limit || 6 });
		}
		if (!this.localIndex) this.localIndex = new LayeredIndex(this.siteChunks, this.packs);
		return Promise.resolve(this.localIndex.search(query, limit || 6));
	};
	WorkerClient.prototype.answer = function (query) {
		if (this.worker && this.usingWorker) {
			return this.call({ type: 'answer', query: query });
		}
		if (!this.localIndex) this.localIndex = new LayeredIndex(this.siteChunks, this.packs);
		return Promise.resolve(this.localIndex.answer(query));
	};
	/** Route an external surface's candidate (identity / core KB)
	 * through the same unified executive selection, in-worker
	 * when the worker is up. */
	WorkerClient.prototype.finalizeAnswer = function (query, result) {
		if (this.worker && this.usingWorker) {
			return this.call({ type: 'finalize', query: query, result: {
				answered: result.answered, text: result.text,
				mechanism: result.mechanism,
				confidence: result.confidence,
				citations: result.citations || [],
			} });
		}
		if (!this.localIndex) this.localIndex = new LayeredIndex(this.siteChunks, this.packs);
		return Promise.resolve(
			this.localIndex.finalizeExternal(query, result));
	};
	WorkerClient.prototype.verify = function (path, code) {
		if (this.worker && this.usingWorker) {
			return this.call({ type: 'verify', path: path, code: code });
		}
		return Promise.resolve(verifyStatic(path, code));
	};
	WorkerClient.prototype.terminate = function () {
		if (this.worker) this.worker.terminate();
		this.worker = null;
		this.usingWorker = false;
	};

	/* ----------------------------------------------------------- UI */

	var HARNESS_CSS = [
		'.spai-h{font-family:system-ui,sans-serif;color:#1c2430;max-width:1100px;margin:0 auto}',
		'.spai-h *{box-sizing:border-box}',
		'.spai-h-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:12px 0}',
		'.spai-h-tab{border:1px solid #b9c4d4;background:#fff;border-radius:999px;padding:10px 18px;cursor:pointer;font:inherit;min-height:44px}',
		'.spai-h-tab[aria-selected="true"]{background:#1d4ed8;color:#fff;border-color:#1d4ed8}',
		'.spai-h-panel{border:1px solid #d8dee8;border-radius:14px;padding:16px;background:#fff}',
		'.spai-h-btn{padding:10px 16px;border:0;border-radius:10px;background:#1d4ed8;color:#fff;font:inherit;cursor:pointer;min-height:44px}',
		'.spai-h-btn.secondary{background:#eef2f7;color:#1c2430;border:1px solid #b9c4d4}',
		'.spai-h-btn.danger{background:#b91c1c}',
		'.spai-h-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0}',
		'.spai-h-log{display:flex;flex-direction:column;gap:10px;max-height:50vh;overflow:auto;padding:12px;border:1px solid #d8dee8;border-radius:12px}',
		'.spai-h-msg{padding:10px 12px;border-radius:12px;max-width:90%;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere}',
		'.spai-h-user{align-self:flex-end;background:#1d4ed8;color:#fff}',
		'.spai-h-bot{align-self:flex-start;background:#eef2f7}',
		'.spai-h-cites{font-size:.85em;margin-top:6px}',
		'.spai-h-input{flex:1;padding:12px;border:1px solid #b9c4d4;border-radius:10px;font:inherit;min-height:44px}',
		'.spai-h-editorwrap{display:grid;grid-template-columns:220px 1fr;gap:12px}',
		'@media(max-width:700px){.spai-h-editorwrap{grid-template-columns:1fr}}',
		'.spai-h-tree{border:1px solid #d8dee8;border-radius:10px;padding:8px;overflow:auto;max-height:60vh}',
		'.spai-h-tree button{display:block;width:100%;text-align:left;background:none;border:0;padding:8px;cursor:pointer;font:inherit;border-radius:6px;min-height:36px}',
		'.spai-h-tree button[aria-current="true"]{background:#dbeafe}',
		'.spai-h-code{position:relative;border:1px solid #b9c4d4;border-radius:10px;overflow:hidden;background:#0f172a}',
		'.spai-h-code pre,.spai-h-code textarea{margin:0;padding:12px;font:13px/1.5 ui-monospace,Menlo,Consolas,monospace;white-space:pre;overflow:auto;min-height:320px}',
		'.spai-h-code pre{color:#e2e8f0;pointer-events:none}',
		'.spai-h-code textarea{position:absolute;inset:0;width:100%;height:100%;background:transparent;color:transparent;caret-color:#fff;border:0;resize:vertical}',
		'.spai-h-kw{color:#93c5fd}.spai-h-str{color:#86efac}.spai-h-num{color:#fca5a5}.spai-h-com{color:#94a3b8;font-style:italic}',
		'.spai-h-note{font-size:.9em;color:#475569}',
		'.spai-h-identity{width:100%;min-height:180px;padding:12px;border:1px solid #b9c4d4;border-radius:10px;font:13px/1.5 ui-monospace,Menlo,Consolas,monospace;box-sizing:border-box}',
		'.spai-h-err{color:#b91c1c}.spai-h-ok{color:#15803d}',
		'.spai-h-diff{background:#0f172a;color:#e2e8f0;border-radius:10px;padding:12px;overflow:auto;font:12px/1.5 ui-monospace,monospace;white-space:pre}',
		'.spai-h-pack{border:1px solid #d8dee8;border-radius:10px;padding:10px 12px;margin:8px 0}',
		'.spai-h :focus-visible{outline:3px solid #f59e0b;outline-offset:2px}',
		'@media(forced-colors:active){.spai-h-tab[aria-selected="true"]{forced-color-adjust:none}}',
	].join('\n');

	function el(tag, className, text) {
		var node = document.createElement(tag);
		if (className) node.className = className;
		if (text != null) node.textContent = text;
		return node;
	}
	function button(label, className, onClick) {
		var b = el('button', 'spai-h-btn' + (className ? ' ' + className : ''), label);
		b.type = 'button';
		if (onClick) b.addEventListener('click', onClick);
		return b;
	}
	function download(name, blob) {
		var a = document.createElement('a');
		a.href = URL.createObjectURL(blob);
		a.download = name;
		document.body.appendChild(a);
		a.click();
		setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
	}
	/** Lightweight syntax highlight (keywords/strings/numbers/comments). */
	function highlight(code, lang) {
		var keywords = lang === 'python'
			? 'def|class|return|if|elif|else|for|while|import|from|try|except|with|as|pass|None|True|False|lambda|yield|raise'
			: lang === 'rust'
				? 'fn|let|mut|struct|enum|impl|trait|pub|use|match|if|else|for|while|loop|return|const|static|mod|where|async|await|move|ref|self|Self|true|false'
				: 'function|const|let|var|return|if|else|for|while|class|extends|new|import|from|export|async|await|try|catch|throw|typeof|instanceof|of|in|switch|case|break|continue|this|null|true|false|void|int|char|float|double|bool|struct|typedef|unsigned|long|short|static|sizeof';
		var pattern = new RegExp(
			'(\\/\\/[^\\n]*|#[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)' +
			'|("(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|`(?:\\\\.|[^`\\\\])*`)' +
			'|\\b(' + keywords + ')\\b' +
			'|\\b(\\d[\\d_]*(?:\\.\\d+)?)\\b', 'g');
		return esc(code).replace(pattern, function (m, com, str, kw, num) {
			if (com) return '<span class="spai-h-com">' + m + '</span>';
			if (str) return '<span class="spai-h-str">' + m + '</span>';
			if (kw) return '<span class="spai-h-kw">' + m + '</span>';
			if (num) return '<span class="spai-h-num">' + m + '</span>';
			return m;
		});
	}

	/**
	 * Mount the full harness. kb is the core KnowledgeBase (site +
	 * developer chunks); options: {persona, engineUrl, harnessUrl,
	 * mlUrl, reasoningUrl, plusUrl (derived from harnessUrl when
	 * omitted), config (Plugins settings; defaults to the page's
	 * STANPRESS_AI_CONFIG),
	 * store}. Returns a handle for tests/hosts.
	 */
	function mountHarness(root, kb, options) {
		options = options || {};
		var c = core();
		var persona = c ? c.personaFrom(options, kb)
			: { personaName: 'Orion-Synthexis', personaVoice: '' };
		if (!document.getElementById('stanpress-ai-harness-css')) {
			var style = el('style');
			style.id = 'stanpress-ai-harness-css';
			style.textContent = HARNESS_CSS;
			document.head.appendChild(style);
		}
		root.classList.add('spai-h');
		root.textContent = '';

		var siteChunks = kb && kb.chunks ? kb.chunks : [];
		var packs = [];
		var workspace = new Workspace([
			{ path: 'index.html', text: '<!DOCTYPE html>\n<html lang="en">\n<head><meta charset="utf-8"><title>My project</title></head>\n<body>\n<h1 id="title">Hello</h1>\n</body>\n</html>\n' },
			{ path: 'main.js', text: 'console.log("hello from the harness");\nwindow.__spaiAssert("title exists", !!document.getElementById("title"));\n' },
			{ path: 'README.md', text: '# My project\n\nEdit files, ask ' + persona.personaName + ' for changes, verify, accept or reject.\n' },
		]);
		var skills = new Skills();
		var siteIdentity = normalizeIdentity(
			options.identity || (kb && kb.identity) ||
			(kb && kb.index && kb.index.identity));
		var visitorIdentity = {};
		var identityEditors = {};
		var store = options.store || defaultStore();
		var client = new WorkerClient({
			engineUrl: options.engineUrl || '',
			harnessUrl: options.harnessUrl || '',
			mlUrl: options.mlUrl || '',
			reasoningUrl: options.reasoningUrl || '',
			plusUrl: options.plusUrl || '',
			config: options.config || null,
		});
		var currentFile = 'main.js';
		var proposal = null;
		var folderHandle = null;

		var status = el('p', 'spai-h-note', 'Starting…');
		status.setAttribute('aria-live', 'polite');
		root.appendChild(status);

		/* tabs */
		var tabBar = el('div', 'spai-h-tabs');
		tabBar.setAttribute('role', 'tablist');
		tabBar.setAttribute('aria-label', 'Coding harness panels');
		root.appendChild(tabBar);
		var panels = {};
		[['chat', 'Chat'], ['workspace', 'Workspace'], ['packs', 'Knowledge Packs'],
			['identity', 'Identity'], ['verify', 'Verify']]
			.forEach(function (pair, idx) {
				var tab = el('button', 'spai-h-tab', pair[1]);
				tab.type = 'button';
				tab.setAttribute('role', 'tab');
				tab.setAttribute('aria-selected', idx === 0 ? 'true' : 'false');
				tab.id = 'spai-h-tab-' + pair[0];
				var panel = el('section', 'spai-h-panel');
				panel.setAttribute('role', 'tabpanel');
				panel.setAttribute('aria-labelledby', tab.id);
				panel.hidden = idx !== 0;
				tab.addEventListener('click', function () { selectTab(pair[0]); });
				tabBar.appendChild(tab);
				root.appendChild(panel);
				panels[pair[0]] = { tab: tab, panel: panel };
			});
		function selectTab(name) {
			Object.keys(panels).forEach(function (key) {
				panels[key].tab.setAttribute('aria-selected', key === name ? 'true' : 'false');
				panels[key].panel.hidden = key !== name;
			});
		}

		function say(message) { status.textContent = message; }
		function persist() {
			var jobs = [
				store.set('packs', packs),
				store.set('workspace', workspace.toFiles()),
				store.set('skills', skills.exportPack([])),
				store.set('identity', visitorIdentity),
			];
			opfsSaveWorkspace(workspace.toFiles());
			return Promise.all(jobs).catch(function (err) { say(quotaMessage(err)); });
		}
		function indexInputs() {
			var idPack = buildIdentityPack(visitorIdentity);
			return {
				chunks: siteChunksForIdentity(siteChunks, visitorIdentity),
				packs: idPack ? [idPack].concat(packs) : packs,
			};
		}
		function reindex() {
			var inputs = indexInputs();
			return client.reindex(inputs.chunks, inputs.packs).then(function () {
				say('Ready. ' + (client.usingWorker
					? 'AI runs in a Web Worker (page stays responsive).'
					: 'AI runs on the main thread (worker unavailable here).') +
					' Your packs and files stay in this browser only.');
			});
		}

		/* ---------------- chat panel ---------------- */
		var chatPanel = panels.chat.panel;
		chatPanel.appendChild(el('h2', null, 'Ask ' + persona.personaName));
		chatPanel.appendChild(el('p', 'spai-h-note',
			'Answers search your imported packs first, then the developer pack, ' +
			'then this website — citations say which. Ask for a code change ' +
			'(e.g. “change main.js to log the title”) and you get a diff to ' +
			'verify, accept, or reject. ' + privacyDisclosure(persona.personaName)));
		var log = el('div', 'spai-h-log');
		log.setAttribute('aria-live', 'polite');
		log.appendChild(el('div', 'spai-h-msg spai-h-bot',
			'Hi! I\'m ' + persona.personaName + '. Import a Knowledge Pack, open ' +
			'a project in Workspace, or just ask me about this website.'));
		chatPanel.appendChild(log);
		var form = el('form', 'spai-h-row');
		var input = el('input', 'spai-h-input');
		input.type = 'text';
		input.placeholder = 'Ask, or request a code change…';
		input.setAttribute('aria-label', 'Ask or request a code change');
		form.appendChild(input);
		var sendBtn = button('Send');
		sendBtn.type = 'submit';
		form.appendChild(sendBtn);
		chatPanel.appendChild(form);
		var proposalBox = el('div');
		chatPanel.appendChild(proposalBox);

		function renderCitations(msg, citations) {
			if (!citations || !citations.length) return;
			var box = el('div', 'spai-h-cites', 'Sources: ');
			citations.forEach(function (cite, i) {
				if (i) box.appendChild(document.createTextNode(' · '));
				var label = (cite.title || cite.url) + ' [' +
					(cite.layerLabel || LAYER_LABEL[cite.layer] || 'This website') +
					(cite.packName ? ': ' + cite.packName : '') + ']';
				if (/^pack:\/\//.test(String(cite.url || ''))) {
					box.appendChild(el('span', null, label));
				} else {
					var a = el('a', null, label);
					a.href = /^(https?:\/\/|\/|\.\/|\.\.\/|#|[\w.-]+(?:\/[\w./-]*)?(?:[?#].*)?)$/i
						.test(String(cite.url || '')) &&
						!/^\s*(javascript|data|vbscript):/i.test(String(cite.url || ''))
						? cite.url : '#';
					a.rel = 'noopener';
					box.appendChild(a);
				}
			});
			msg.appendChild(box);
		}
		function botSay(text, citations, meta) {
			var msg = el('div', 'spai-h-msg spai-h-bot', text);
			renderCitations(msg, citations);
			/* Brain-process attribution + confidence, when the
			 * answer path produced them (worker or main thread). */
			if (meta && (meta.attribution ||
				typeof meta.confidence === 'number')) {
				msg.appendChild(el('div', 'spai-h-note',
					(typeof meta.confidence === 'number'
						? 'confidence=' + meta.confidence.toFixed(2) + ' '
						: '') + (meta.attribution || '')));
			}
			log.appendChild(msg);
			log.scrollTop = log.scrollHeight;
			return msg;
		}

		function showProposal() {
			proposalBox.textContent = '';
			if (!proposal) return;
			proposalBox.appendChild(el('h3', null, 'Proposed change: ' + proposal.path));
			if (proposal.rationale) {
				proposalBox.appendChild(el('p', 'spai-h-note', proposal.rationale));
			}
			var diff = el('pre', 'spai-h-diff', proposal.diff);
			proposalBox.appendChild(diff);
			var verdict = el('p', 'spai-h-note', 'Verifying…');
			proposalBox.appendChild(verdict);
			client.verify(proposal.path, proposal.after).then(function (result) {
				proposal.verification = result;
				verdict.textContent = (result.ok ? '✓ Verifier passed' : '✗ Verifier found problems') +
					' — ' + result.method +
					(result.errors.length ? ': ' + result.errors.map(function (e) {
						return (e.line ? 'line ' + e.line + ': ' : '') + e.message;
					}).join('; ') : '');
				verdict.className = result.ok ? 'spai-h-ok' : 'spai-h-err';
			});
			var row = el('div', 'spai-h-row');
			row.appendChild(button('Accept change', null, function () {
				try {
					applyProposal(workspace, proposal);
					skills.learnFromProposal(proposal);
					botSay('Applied to ' + proposal.path + ' and learned it as a skill. ' +
						'Export your skills from the Packs panel to carry them to another site.');
					proposal = null;
					showProposal();
					renderTree();
					openFile(currentFile);
					persist();
				} catch (err) { botSay(String(err.message || err)); }
			}));
			row.appendChild(button('Reject', 'secondary', function () {
				rejectProposal(proposal);
				botSay('Rejected — ' + proposal.path + ' is unchanged.');
				proposal = null;
				showProposal();
			}));
			row.appendChild(button('Run in sandbox', 'secondary', function () {
				selectTab('verify');
				runSandbox();
			}));
			proposalBox.appendChild(row);
		}


		/* "remember that …" proposes a MEMORY.md update; the visitor
		 * accepts or rejects — memory is never auto-harvested. */
		function showMemoryProposal(fact) {
			proposalBox.textContent = '';
			proposalBox.appendChild(el('h3', null, 'Add to your MEMORY.md?'));
			proposalBox.appendChild(el('p', 'spai-h-note',
				'“' + fact + '” — stored only in this browser, never ' +
				'harvested by this website.'));
			var row = el('div', 'spai-h-row');
			row.appendChild(button('Remember it', null, function () {
				var eff = effectiveIdentity(siteIdentity, visitorIdentity);
				visitorIdentity.memory = c && c.appendMemory
					? c.appendMemory(eff.identity.memory, fact)
					: eff.identity.memory + '\n- ' + fact + '\n';
				proposalBox.textContent = '';
				renderIdentity();
				persist();
				reindex();
				botSay('Saved to your MEMORY.md on this device. ' +
					'Edit or delete it anytime in the Identity tab.');
			}));
			row.appendChild(button('No thanks', 'secondary', function () {
				proposalBox.textContent = '';
				botSay('Not saved. Nothing was stored.');
			}));
			proposalBox.appendChild(row);
		}

		/** Code-change request: macro match, else retrieved code block,
		 * else an honest explanation. Always a diff, never auto-applied. */
		function proposeChange(question) {
			var fileMatch = /([\w./-]+\.(?:js|mjs|ts|tsx|jsx|html|css|py|rs|c|cpp|md|txt|json))\b/i
				.exec(question);
			var path = fileMatch ? safePath(fileMatch[1]) : currentFile;
			var before = workspace.read(path);
			if (before === null) {
				botSay('There is no ' + path + ' in the workspace yet. Create it in ' +
					'the Workspace panel first, then ask again.');
				return Promise.resolve();
			}
			var macro = skills.matchMacro(question);
			if (macro) {
				macro.uses++;
				proposal = makeProposal(path, before, macro.template,
					'From your learned skill “' + macro.name + '”.');
				showProposal();
				return Promise.resolve();
			}
			return client.search(question, 6).then(function (hits) {
				var codeHit = null;
				(hits || []).forEach(function (hit) {
					if (!codeHit && /```/.test(hit.chunk.text)) codeHit = hit;
				});
				if (codeHit) {
					var block = /```[a-z]*\n([\s\S]*?)```/.exec(codeHit.chunk.text);
					if (block) {
						proposal = makeProposal(path, before, block[1].replace(/\n$/, '') + '\n',
							'Code from ' + (LAYER_LABEL[codeHit.layer] || 'a pack') +
							' (' + codeHit.chunk.title + '). Review the diff before accepting.');
						showProposal();
						return;
					}
				}
				botSay('I could not find code for that in your packs or this website, ' +
					'so I will not invent a change. Import a pack with an example, ' +
					'or edit ' + path + ' directly in Workspace and use Verify.');
			});
		}

		form.addEventListener('submit', function (event) {
			event.preventDefault();
			var q = input.value.trim();
			if (!q) return;
			input.value = '';
			log.appendChild(el('div', 'spai-h-msg spai-h-user', q));
			log.scrollTop = log.scrollHeight;
			var fact = c && c.memoryProposal ? c.memoryProposal(q) : null;
			if (fact) { showMemoryProposal(fact); return; }
			var eff = effectiveIdentity(siteIdentity, visitorIdentity);
			var idAns = c && c.identityAnswer
				? c.identityAnswer(q, persona, eff.identity) : null;
			if (idAns) {
				/* Identity is a surface of the one executive too:
				 * exact-plan selection, disclosure verbatim. */
				client.finalizeAnswer(q, idAns).then(function (fin) {
					botSay(fin.text, fin.citations, fin);
				}).catch(function () {
					botSay(idAns.text, idAns.citations, idAns);
				});
				return;
			}
			if (/\b(change|edit|fix|add|write|implement|create|update|refactor)\b/i.test(q) &&
				/\b(file|code|function|\.js|\.ts|\.html|\.css|\.py|\.rs|main|index)\b/i.test(q)) {
				proposeChange(q);
				return;
			}
			/* Ordering: MC / math / code questions go to the
			 * core executive first (MC letter selection,
			 * calculator ledger, code verification via
			 * answerAsync) — layered retrieval prose must not
			 * preempt them. Other questions keep retrieval
			 * first, with the core as the declined fallback.
			 * Either way the candidate routes through unified
			 * selection (finalizeAnswer) before display. */
			var structuredCue = /\([A-F]\)/.test(q) ||
				(/\d/.test(q) && /\b(how many|how much|what is|calculate|compute|remain|left|each|equally)\b/i.test(q)) ||
				/\b(write|implement|code|function|program)\b/i.test(q);
			var coreFirst = structuredCue && kb &&
				(kb.answerAsync || kb.answer);
			var runCore = function () {
				return kb.answerAsync ? kb.answerAsync(q)
					: Promise.resolve(kb.answer(q));
			};
			var showCore = function (coreAnswer) {
				if (coreAnswer && coreAnswer.answered) {
					return client.finalizeAnswer(q, coreAnswer)
						.then(function (fin) {
							botSay(fin.text, fin.citations, fin);
							return true;
						}).catch(function () {
							botSay(coreAnswer.text,
								coreAnswer.citations, coreAnswer);
							return true;
						});
				}
				return Promise.resolve(false);
			};
			var runLayered = function () {
				return client.answer(q).then(function (result) {
					if (!result.answered && kb &&
							(kb.answerAsync || kb.answer)) {
						return runCore().then(function (coreAnswer) {
							return showCore(coreAnswer)
								.then(function (shown) {
									if (!shown) {
										botSay(result.text,
											result.citations, result);
									}
								});
						});
					}
					botSay(result.text, result.citations, result);
					return null;
				});
			};
			(coreFirst
				? runCore().then(function (coreAnswer) {
					return showCore(coreAnswer)
						.then(function (shown) {
							return shown ? null : runLayered();
						});
				})
				: runLayered()
			).catch(function (err) { botSay('Something went wrong: ' + err.message); });
		});

		/* ---------------- workspace panel ---------------- */
		var wsPanel = panels.workspace.panel;
		wsPanel.appendChild(el('h2', null, 'Project workspace'));
		wsPanel.appendChild(el('p', 'spai-h-note',
			'Files live in your browser (OPFS/IndexedDB). Open a local folder ' +
			'(Chromium), import a .zip, or start here — export a .zip anytime.'));
		var wsRow = el('div', 'spai-h-row');
		var zipInput = el('input');
		zipInput.type = 'file';
		zipInput.accept = '.zip';
		zipInput.hidden = true;
		zipInput.setAttribute('aria-label', 'Import workspace zip');
		wsRow.appendChild(button('Import .zip', 'secondary', function () { zipInput.click(); }));
		wsRow.appendChild(zipInput);
		wsRow.appendChild(button('Export .zip', 'secondary', function () {
			download('orion-workspace.zip',
				new Blob([workspace.exportZip()], { type: 'application/zip' }));
		}));
		if (typeof global.showDirectoryPicker === 'function') {
			wsRow.appendChild(button('Open local folder…', 'secondary', function () {
				global.showDirectoryPicker().then(function (handle) {
					folderHandle = handle;
					return readFolder(handle, '');
				}).then(function (files) {
					workspace.importFiles(files, true);
					currentFile = workspace.list()[0] || currentFile;
					renderTree();
					openFile(currentFile);
					persist();
					say('Opened local folder: ' + files.length + ' files. ' +
						'“Save to folder” writes back with your permission.');
				}).catch(function (err) {
					if (err && err.name !== 'AbortError') say('Could not open folder: ' + err.message);
				});
			}));
			wsRow.appendChild(button('Save to folder', 'secondary', function () {
				if (!folderHandle) { say('Open a local folder first.'); return; }
				writeFolder(folderHandle, workspace.toFiles()).then(function () {
					say('Saved workspace back to the local folder.');
				}).catch(function (err) { say('Could not save: ' + err.message); });
			}));
		}
		wsPanel.appendChild(wsRow);

		function readFolder(dir, prefix) {
			var out = [];
			var iterator = dir.values();
			function next() {
				return iterator.next().then(function (step) {
					if (step.done) return out;
					var handle = step.value;
					var job = handle.kind === 'directory'
						? readFolder(handle, prefix + handle.name + '/')
							.then(function (files) { out = out.concat(files); })
						: handle.getFile().then(function (file) { return file.text(); })
							.then(function (text) {
								out.push({ path: prefix + handle.name, text: text });
							});
					return job.then(next);
				});
			}
			return next();
		}
		function writeFolder(dir, files) {
			return Promise.all(files.map(function (file) {
				var parts = safePath(file.path).split('/');
				var walk = Promise.resolve(dir);
				parts.slice(0, -1).forEach(function (part) {
					walk = walk.then(function (d) {
						return d.getDirectoryHandle(part, { create: true });
					});
				});
				return walk.then(function (d) {
					return d.getFileHandle(parts[parts.length - 1], { create: true });
				}).then(function (handle) { return handle.createWritable(); })
					.then(function (w) {
						return w.write(file.text).then(function () { return w.close(); });
					});
			}));
		}
		zipInput.addEventListener('change', function () {
			var file = zipInput.files && zipInput.files[0];
			if (!file) return;
			file.arrayBuffer().then(zipRead).then(function (entries) {
				workspace.importFiles(entries, true);
				currentFile = workspace.list()[0] || currentFile;
				renderTree();
				openFile(currentFile);
				persist();
				say('Imported workspace: ' + entries.length + ' files.');
			}).catch(function (err) { say(String(err.message || err)); });
		});

		var editorWrap = el('div', 'spai-h-editorwrap');
		var tree = el('div', 'spai-h-tree');
		tree.setAttribute('aria-label', 'Workspace files');
		var editorSide = el('div');
		var fileRow = el('div', 'spai-h-row');
		var fileLabel = el('strong', null, currentFile);
		fileRow.appendChild(fileLabel);
		fileRow.appendChild(button('New file', 'secondary', function () {
			var name = global.prompt('New file name (e.g. notes.md or src/app.js):');
			if (!name) return;
			try {
				workspace.create(name, '');
				currentFile = safePath(name);
				renderTree();
				openFile(currentFile);
				persist();
			} catch (err) { say(err.message); }
		}));
		fileRow.appendChild(button('Rename', 'secondary', function () {
			var name = global.prompt('Rename ' + currentFile + ' to:', currentFile);
			if (!name) return;
			try {
				currentFile = workspace.rename(currentFile, name);
				renderTree();
				openFile(currentFile);
				persist();
			} catch (err) { say(err.message); }
		}));
		fileRow.appendChild(button('Delete', 'secondary', function () {
			if (!global.confirm('Delete ' + currentFile + ' from the workspace?')) return;
			workspace.remove(currentFile);
			currentFile = workspace.list()[0] || '';
			renderTree();
			openFile(currentFile);
			persist();
		}));
		fileRow.appendChild(button('Download file', 'secondary', function () {
			download(baseName(currentFile),
				new Blob([workspace.read(currentFile) || ''], { type: 'text/plain' }));
		}));
		editorSide.appendChild(fileRow);
		var codeWrap = el('div', 'spai-h-code');
		var pre = el('pre');
		pre.setAttribute('aria-hidden', 'true');
		var textarea = el('textarea');
		textarea.setAttribute('aria-label', 'Code editor');
		textarea.spellcheck = false;
		codeWrap.appendChild(pre);
		codeWrap.appendChild(textarea);
		editorSide.appendChild(codeWrap);
		editorWrap.appendChild(tree);
		editorWrap.appendChild(editorSide);
		wsPanel.appendChild(editorWrap);

		function paintEditor() {
			pre.innerHTML = highlight(textarea.value, langOf(currentFile)) + '\n';
			pre.scrollTop = textarea.scrollTop;
			pre.scrollLeft = textarea.scrollLeft;
		}
		textarea.addEventListener('input', function () {
			if (currentFile) workspace.write(currentFile, textarea.value);
			paintEditor();
			persist();
		});
		textarea.addEventListener('scroll', paintEditor);
		textarea.addEventListener('keydown', function (event) {
			if (event.key === 'Tab') {
				event.preventDefault();
				var start = textarea.selectionStart;
				textarea.setRangeText('  ', start, textarea.selectionEnd, 'end');
				textarea.dispatchEvent(new Event('input'));
			}
		});
		function openFile(path) {
			currentFile = path || '';
			fileLabel.textContent = currentFile || '(no file)';
			textarea.value = currentFile ? (workspace.read(currentFile) || '') : '';
			paintEditor();
			renderTree();
		}
		function renderTree() {
			tree.textContent = '';
			workspace.list().forEach(function (path) {
				var b = el('button', null, path);
				b.type = 'button';
				b.setAttribute('aria-current', path === currentFile ? 'true' : 'false');
				b.addEventListener('click', function () { openFile(path); });
				tree.appendChild(b);
			});
			if (!workspace.list().length) {
				tree.appendChild(el('p', 'spai-h-note', 'No files yet — create one or import a .zip.'));
			}
		}

		/* ---------------- packs panel ---------------- */
		var packsPanel = panels.packs.panel;
		packsPanel.appendChild(el('h2', null, 'Knowledge Packs'));
		packsPanel.appendChild(el('p', 'spai-h-note',
			'Precedence: your imported packs first, then the developer pack ' +
			'shipped with this site, then the website itself. Your packs are ' +
			'stored only in this browser (IndexedDB/OPFS) — clear them anytime; ' +
			'they never touch the site or its hosting. ' +
			privacyDisclosure(persona.personaName)));
		var packRow = el('div', 'spai-h-row');
		var packInput = el('input');
		packInput.type = 'file';
		packInput.multiple = true;
		packInput.accept = '.md,.markdown,.txt,.json,.jsonl,.html,.htm,.zip,' +
			'.js,.ts,.tsx,.jsx,.css,.py,.rs,.c,.h,.cpp,.java,.go,.rb,.php,.sh,.toml,.yaml,.yml,.xml,.csv,.gd,.lua,.sql';
		packInput.hidden = true;
		packInput.setAttribute('aria-label', 'Import Knowledge Pack files');
		var folderInput = el('input');
		folderInput.type = 'file';
		folderInput.hidden = true;
		folderInput.setAttribute('webkitdirectory', '');
		folderInput.setAttribute('aria-label', 'Import Knowledge Pack folder');
		packRow.appendChild(button('Import pack files…', null, function () { packInput.click(); }));
		packRow.appendChild(button('Import folder…', 'secondary', function () { folderInput.click(); }));
		packRow.appendChild(packInput);
		packRow.appendChild(folderInput);
		packRow.appendChild(button('Clear all my packs', 'danger', function () {
			if (!global.confirm('Delete all your imported packs from this browser?')) return;
			packs = [];
			renderPacks();
			persist();
			reindex();
		}));
		packsPanel.appendChild(packRow);
		var packList = el('div');
		packsPanel.appendChild(packList);
		packsPanel.appendChild(el('h3', null, 'Learned skills'));
		packsPanel.appendChild(el('p', 'spai-h-note',
			'Skills are macros learned from accepted changes plus the Online RLS ' +
			'weights. Export one .json and import it on any StanPress site to ' +
			'carry your customized ' + persona.personaName + ' with you. ' +
			'Exporting is the only way they leave this device, and only when ' +
			'you choose it: ' + privacyDisclosure(persona.personaName)));
		var skillRow = el('div', 'spai-h-row');
		var skillInput = el('input');
		skillInput.type = 'file';
		skillInput.accept = '.json';
		skillInput.hidden = true;
		skillInput.setAttribute('aria-label', 'Import skills pack');
		var includeIdentity = el('input');
		includeIdentity.type = 'checkbox';
		includeIdentity.checked = true;
		var includeIdentityLabel = el('label');
		includeIdentityLabel.appendChild(includeIdentity);
		includeIdentityLabel.appendChild(document.createTextNode(
			' Include my identity files (SOUL/MEMORY/PERSONALITY)'));
		skillRow.appendChild(includeIdentityLabel);
		skillRow.appendChild(button('Export skills + my packs (.json)', 'secondary', function () {
			download('orion-synthexis-skills.json', new Blob(
				[JSON.stringify(skills.exportPack(packs,
					includeIdentity.checked ? visitorIdentity : null), null, 2)],
				{ type: 'application/json' }));
		}));
		skillRow.appendChild(button('Import skills (.json)…', 'secondary', function () {
			skillInput.click();
		}));
		skillRow.appendChild(skillInput);
		packsPanel.appendChild(skillRow);
		var skillNote = el('p', 'spai-h-note', '');
		packsPanel.appendChild(skillNote);
		function renderSkills() {
			skillNote.textContent = skills.macros.length + ' learned macro(s), ' +
				skills.accepted + ' accepted change(s).';
		}

		function importPackFiles(fileList, packName) {
			var files = Array.from(fileList || []);
			if (!files.length) return Promise.resolve();
			var jobs = files.map(function (file) {
				var path = file.webkitRelativePath || file.name;
				if (extOf(path) === 'zip') {
					return file.arrayBuffer().then(zipRead);
				}
				return file.text().then(function (text) {
					return [{ path: path, text: text }];
				});
			});
			return Promise.all(jobs).then(function (groups) {
				var flat = [].concat.apply([], groups);
				var name = packName || (files.length === 1
					? baseName(files[0].name).replace(/\.[^.]+$/, '')
					: 'Imported pack (' + flat.length + ' files)');
				var pack = buildPack(name, flat, { layer: 'visitor' });
				if (!pack.chunks.length) {
					say('No readable text found in those files. Supported: ' +
						'.md .txt .json .jsonl .html .zip, folders, and code files.');
					return;
				}
				packs.push(pack);
				renderPacks();
				return persist().then(reindex).then(function () {
				say('Imported “' + pack.name + '”: ' + pack.chunks.length +
					' passages from ' + pack.files.length + ' file(s)' +
					(pack.skippedFiles ? ' (' + pack.skippedFiles + ' skipped)' : '') +
					'. It now outranks the developer pack and website.');
				});
			}).catch(function (err) { say(quotaMessage(err)); });
		}
		packInput.addEventListener('change', function () {
			importPackFiles(packInput.files);
			packInput.value = '';
		});
		folderInput.addEventListener('change', function () {
			importPackFiles(folderInput.files, 'Imported folder');
			folderInput.value = '';
		});
		skillInput.addEventListener('change', function () {
			var file = skillInput.files && skillInput.files[0];
			if (!file) return;
			file.text().then(function (text) {
				var result = skills.importPack(JSON.parse(text));
				packs = packs.concat(result.visitorPacks);
				if (result.identity) {
					visitorIdentity = Object.assign({}, visitorIdentity, result.identity);
					renderIdentity();
				}
				renderPacks();
				renderSkills();
				persist();
				reindex();
				say('Imported skills: ' + result.macrosAdded + ' macro(s), ' +
					result.visitorPacks.length + ' pack(s).');
			}).catch(function (err) { say(String(err.message || err)); });
			skillInput.value = '';
		});

		function renderPacks() {
			packList.textContent = '';
			var devCount = siteChunks.filter(function (chunk) {
				return layerOfChunk(chunk) === 'developer';
			}).length;
			var siteCount = siteChunks.length - devCount;
			packList.appendChild(el('p', 'spai-h-note',
				'Shipped with this site: developer pack ' + devCount +
				' passage(s) · website ' + siteCount + ' passage(s).'));
			if (!packs.length) {
				packList.appendChild(el('p', 'spai-h-note',
					'No packs imported yet. Try a language doc, your notes, or a ' +
					'folder of code — answers will cite “Your pack” first.'));
			}
			packs.forEach(function (pack) {
				var box = el('div', 'spai-h-pack');
				var title = el('strong', null, pack.name + ' ');
				box.appendChild(title);
				box.appendChild(el('span', 'spai-h-note',
					'[' + LAYER_LABEL[pack.layer] + '] ' + pack.chunks.length +
					' passages · ' + pack.files.length + ' files · ' +
					Math.round(pack.bytes / 102.4) / 10 + ' KB'));
				var row = el('div', 'spai-h-row');
				var toggle = el('label');
				var checkbox = el('input');
				checkbox.type = 'checkbox';
				checkbox.checked = pack.enabled !== false;
				checkbox.addEventListener('change', function () {
					pack.enabled = checkbox.checked;
					persist();
					reindex();
				});
				toggle.appendChild(checkbox);
				toggle.appendChild(document.createTextNode(' Enabled'));
				row.appendChild(toggle);
				row.appendChild(button('Delete pack', 'secondary', function () {
					packs = packs.filter(function (p) { return p.id !== pack.id; });
					renderPacks();
					persist();
					reindex();
				}));
				box.appendChild(row);
				packList.appendChild(box);
			});
		}


		/* ---------------- identity panel ---------------- */
		var identityPanel = panels.identity.panel;
		identityPanel.appendChild(el('h2', null, 'Identity files'));
		identityPanel.appendChild(el('p', 'spai-h-note',
			'SOUL.md is who ' + persona.personaName + ' is, PERSONALITY.md ' +
			'is its tone and style, and MEMORY.md is durable facts and ' +
			'preferences. This website ships defaults; your edits override ' +
			'them, live only in this browser, and outrank every pack in ' +
			'answers. ' + privacyDisclosure(persona.personaName)));
		function renderIdentity() {
			var eff = effectiveIdentity(siteIdentity, visitorIdentity);
			identityFiles().forEach(function (f) {
				var ed = identityEditors[f.key];
				if (!ed) return;
				ed.textarea.value = eff.identity[f.key];
				ed.badge.textContent = eff.sources[f.key] === 'yours'
					? 'Your version (this browser only)'
					: 'Website default — edit and save to make it yours';
			});
		}
		identityFiles().forEach(function (f) {
			var box = el('div', 'spai-h-pack');
			var head = el('div', 'spai-h-row');
			head.appendChild(el('strong', null, f.file));
			var badge = el('span', 'spai-h-note', '');
			head.appendChild(badge);
			box.appendChild(head);
			var textarea = el('textarea', 'spai-h-identity');
			textarea.setAttribute('aria-label', 'Edit ' + f.file);
			textarea.spellcheck = false;
			box.appendChild(textarea);
			var row = el('div', 'spai-h-row');
			row.appendChild(button('Save ' + f.file, null, function () {
				visitorIdentity[f.key] = textarea.value.trim();
				if (!visitorIdentity[f.key]) delete visitorIdentity[f.key];
				renderIdentity();
				persist();
				reindex();
				say(f.file + ' saved in this browser. It now outranks ' +
					'the website default in answers.');
			}));
			row.appendChild(button('Reset to website default', 'secondary', function () {
				delete visitorIdentity[f.key];
				renderIdentity();
				persist();
				reindex();
				say(f.file + ' reset to the website default.');
			}));
			var fileInput = el('input');
			fileInput.type = 'file';
			fileInput.accept = '.md,.markdown,.txt';
			fileInput.hidden = true;
			fileInput.setAttribute('aria-label', 'Import ' + f.file);
			fileInput.addEventListener('change', function () {
				var file = fileInput.files && fileInput.files[0];
				if (!file) return;
				file.text().then(function (text) {
					visitorIdentity[f.key] = text.trim();
					renderIdentity();
					persist();
					reindex();
					say('Imported ' + file.name + ' as your ' + f.file + '.');
				}).catch(function (err) { say(String(err.message || err)); });
				fileInput.value = '';
			});
			row.appendChild(button('Import .md…', 'secondary', function () {
				fileInput.click();
			}));
			row.appendChild(fileInput);
			row.appendChild(button('Export .md', 'secondary', function () {
				var eff = effectiveIdentity(siteIdentity, visitorIdentity);
				download(f.file, new Blob([eff.identity[f.key] + '\n'],
					{ type: 'text/markdown' }));
			}));
			box.appendChild(row);
			identityPanel.appendChild(box);
			identityEditors[f.key] = { textarea: textarea, badge: badge };
		});
		renderIdentity();

		/* ---------------- verify panel ---------------- */
		var verifyPanel = panels.verify.panel;
		verifyPanel.appendChild(el('h2', null, 'Verify'));
		verifyPanel.appendChild(el('p', 'spai-h-note',
			'Static checks run locally (JS/JSON parsed for real; Python/Rust/C ' +
			'get tokenizer/AST-shape checks — not compilation, and labeled so). ' +
			'TypeScript diagnostics lazy-load the compiler from a CDN on first ' +
			'use; offline, the local check stands. The sandbox runs your ' +
			'HTML/CSS/JS in an isolated iframe and captures console output, ' +
			'errors, and __spaiAssert(name, condition) results.'));
		var verifyRow = el('div', 'spai-h-row');
		var verifyOut = el('div');
		var sandboxMount = el('div');
		function showVerify(result) {
			verifyOut.textContent = '';
			var head = el('p', result.ok ? 'spai-h-ok' : 'spai-h-err',
				(result.ok ? '✓ Passed' : '✗ Problems found') + ' — ' + result.method);
			verifyOut.appendChild(head);
			result.errors.forEach(function (e) {
				verifyOut.appendChild(el('p', 'spai-h-err',
					(e.line ? 'Line ' + e.line + ': ' : '') + e.message));
			});
			(result.warnings || []).forEach(function (w) {
				verifyOut.appendChild(el('p', 'spai-h-note',
					'Warning' + (w.line ? ' line ' + w.line : '') + ': ' + w.message));
			});
		}
		verifyRow.appendChild(button('Check current file', null, function () {
			var code = workspace.read(currentFile) || '';
			if (langOf(currentFile) === 'typescript') {
				verifyOut.textContent = 'Loading TypeScript compiler…';
				verifyTypeScript(currentFile, code).then(showVerify);
			} else {
				client.verify(currentFile, code).then(showVerify);
			}
		}));
		function runSandbox() {
			sandboxMount.textContent = '';
			verifyOut.textContent = 'Running in sandbox…';
			runInSandbox(workspace.toFiles(), { mount: sandboxMount })
				.then(function (result) {
					verifyOut.textContent = '';
					var failed = result.assertions.filter(function (a) { return !a.ok; });
					verifyOut.appendChild(el('p',
						result.errors.length || failed.length ? 'spai-h-err' : 'spai-h-ok',
						result.errors.length || failed.length
							? '✗ Sandbox found problems'
							: '✓ Sandbox run clean'));
					result.console.forEach(function (line) {
						verifyOut.appendChild(el('p', 'spai-h-note',
							'console.' + line.level + ': ' + line.text));
					});
					result.errors.forEach(function (e) {
						verifyOut.appendChild(el('p', 'spai-h-err', 'Error: ' + e));
					});
					result.assertions.forEach(function (a) {
						verifyOut.appendChild(el('p', a.ok ? 'spai-h-ok' : 'spai-h-err',
							(a.ok ? '✓ ' : '✗ ') + a.name));
					});
				});
		}
		verifyRow.appendChild(button('Run workspace in sandbox', 'secondary', runSandbox));
		verifyPanel.appendChild(verifyRow);
		verifyPanel.appendChild(verifyOut);
		verifyPanel.appendChild(sandboxMount);

		/* disclosures: fixed, non-removable */
		root.appendChild(el('p', 'spai-h-note spai-h-disclosure',
			persona.personaName + ' is an Educational AI Technology developed by ' +
			'STANBEYOND / The Stanley Garland Institute.'));
		root.appendChild(el('p', 'spai-h-note spai-h-privacy-disclosure',
			privacyDisclosure(persona.personaName)));

		/* restore persisted state, then index */
		renderTree();
		openFile(currentFile);
		renderPacks();
		renderSkills();
		Promise.all([
			store.get('packs').catch(function () { return null; }),
			store.get('workspace').catch(function () { return null; }),
			store.get('skills').catch(function () { return null; }),
			opfsLoadWorkspace(),
			store.get('identity').catch(function () { return null; }),
		]).then(function (saved) {
			if (Array.isArray(saved[0]) && saved[0].length) packs = saved[0];
			if (Array.isArray(saved[1]) && saved[1].length) {
				workspace.importFiles(saved[1], true);
			} else if (saved[3] && saved[3].length) {
				workspace.importFiles(saved[3], true);
			}
			if (saved[2]) {
				try { skills.importPack(saved[2]); } catch (e) { /* fresh skills */ }
			}
			currentFile = workspace.read(currentFile) !== null
				? currentFile : (workspace.list()[0] || '');
			if (saved[4] && typeof saved[4] === 'object') {
				visitorIdentity = normalizeIdentity(saved[4], true);
			}
			renderTree();
			openFile(currentFile);
			renderPacks();
			renderSkills();
			renderIdentity();
			var inputs = indexInputs();
			return client.start(inputs.chunks, inputs.packs);
		}).then(function () { return reindex(); })
			.catch(function (err) { say(quotaMessage(err)); });

		return {
			persona: persona, workspace: workspace, skills: skills,
			client: client, selectTab: selectTab,
			getPacks: function () { return packs; },
			importPackFiles: importPackFiles,
			proposeChange: proposeChange,
			getProposal: function () { return proposal; },
			getIdentity: function () {
				return effectiveIdentity(siteIdentity, visitorIdentity);
			},
			getVisitorIdentity: function () { return visitorIdentity; },
			setVisitorIdentity: function (identity) {
				visitorIdentity = normalizeIdentity(identity, true);
				renderIdentity();
				return persist().then(reindex);
			},
		};
	}

	var api = {
		version: VERSION,
		LAYERS: LAYERS, LAYER_LABEL: LAYER_LABEL,
		safePath: safePath, packFileText: packFileText, buildPack: buildPack,
		layerOfChunk: layerOfChunk, LayeredIndex: LayeredIndex,
		crc32: crc32, zipWrite: zipWrite, zipRead: zipRead,
		Workspace: Workspace, diffLines: diffLines, unifiedDiff: unifiedDiff,
		makeProposal: makeProposal, applyProposal: applyProposal,
		rejectProposal: rejectProposal,
		langOf: langOf, balanceCheck: balanceCheck, verifyStatic: verifyStatic,
		stripTypes: stripTypes, runnerDocument: runnerDocument,
		runInSandbox: runInSandbox, verifyTypeScript: verifyTypeScript,
		TS_CDN: TS_CDN, Skills: Skills,
		MemoryStore: MemoryStore, IdbStore: IdbStore, quotaMessage: quotaMessage,
		opfsAvailable: opfsAvailable, opfsSaveWorkspace: opfsSaveWorkspace,
		opfsLoadWorkspace: opfsLoadWorkspace,
		workerSource: workerSource, WorkerClient: WorkerClient,
		highlight: highlight, mountHarness: mountHarness,
		identityFiles: identityFiles, normalizeIdentity: normalizeIdentity,
		effectiveIdentity: effectiveIdentity,
		buildIdentityPack: buildIdentityPack,
		siteChunksForIdentity: siteChunksForIdentity,
		privacyDisclosure: privacyDisclosure,
	};
	global.StanPressAIHarness = api;
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
