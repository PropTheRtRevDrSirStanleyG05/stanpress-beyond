/**
 * Orion-Synthexis editor assistance (Gutenberg sidebar).
 *
 * Autocorrect, autofill and suggestions while writing — all client-side
 * via window.StanPressAI (assets/stanpress-ai.js) and the site knowledge
 * pack inlined as window.STANPRESS_AI_KNOWLEDGE. Nothing is ever
 * auto-applied: every suggestion needs an explicit Accept click.
 * GPL-2.0-or-later.
 */
(function () {
	'use strict';
	if (!window.wp || !window.StanPressAI) return;
	var el = wp.element.createElement;
	var useState = wp.element.useState;
	var registerPlugin = wp.plugins && wp.plugins.registerPlugin;
	var PluginSidebar = (wp.editPost && wp.editPost.PluginSidebar) ||
		(wp.editor && wp.editor.PluginSidebar);
	if (!registerPlugin || !PluginSidebar) return;

	/* Persona from plugin settings (inlined config / knowledge pack);
	 * rendered via React text children, never innerHTML. */
	function persona() {
		if (window.StanPressAI.normalizePersona) {
			return window.StanPressAI.normalizePersona(
				window.STANPRESS_AI_CONFIG ||
				(window.STANPRESS_AI_KNOWLEDGE || {}).persona || null);
		}
		return { personaName: 'Orion-Synthexis', personaVoice: '' };
	}
	var kb = null;
	function knowledge() {
		if (!kb) kb = new window.StanPressAI.KnowledgeBase(window.STANPRESS_AI_KNOWLEDGE || { chunks: [] });
		return kb;
	}
	function corpusTexts() {
		return knowledge().chunks.map(function (c) { return c.text; });
	}

	function blockText(block) {
		if (!block) return '';
		var attrs = block.attributes || {};
		var raw = attrs.content || attrs.value || attrs.caption || '';
		return window.StanPressAI.htmlToText(String(raw));
	}
	function documentText() {
		var blocks = wp.data.select('core/block-editor').getBlocks();
		return blocks.map(blockText).filter(Boolean).join('\n');
	}
	function selectedBlock() {
		var select = wp.data.select('core/block-editor');
		var id = select.getSelectedBlockClientId();
		return id ? select.getBlock(id) : null;
	}
	function replaceInSelected(original, replacement) {
		var block = selectedBlock();
		if (!block) return false;
		var attrs = block.attributes || {};
		var key = attrs.content != null ? 'content' : (attrs.value != null ? 'value' : null);
		if (!key) return false;
		var current = String(attrs[key]);
		var next = current.split(original).join(escapeHtml(replacement));
		if (next === current) return false;
		wp.data.dispatch('core/block-editor').updateBlockAttributes(block.clientId, makeAttrs(key, next));
		return true;
	}
	function makeAttrs(key, value) {
		var attrs = {};
		attrs[key] = value;
		return attrs;
	}
	function appendToSelected(text) {
		var block = selectedBlock();
		if (!block) return false;
		var attrs = block.attributes || {};
		if (attrs.content == null) return false;
		var sep = /[.!?]\s*$/.test(String(attrs.content)) ? ' ' : ' ';
		wp.data.dispatch('core/block-editor').updateBlockAttributes(
			block.clientId, { content: String(attrs.content) + sep + escapeHtml(text) });
		return true;
	}

	function SuggestionList(props) {
		if (!props.items.length) {
			return el('p', null, props.emptyText || 'No suggestions — looks clean.');
		}
		return el('ul', { style: { margin: 0, paddingLeft: '1em' } },
			props.items.map(function (item, i) {
				return el('li', { key: i, style: { marginBottom: '8px' } },
					el('div', null, item.label),
					item.detail ? el('div', { style: { color: '#50575e', fontSize: '12px' } }, item.detail) : null,
					el('button', {
						type: 'button', className: 'components-button is-secondary is-small',
						onClick: function () { props.onAccept(item); },
					}, 'Accept'),
					' ',
					el('button', {
						type: 'button', className: 'components-button is-tertiary is-small',
						onClick: function () { props.onDismiss(item); },
					}, 'Dismiss'));
			}));
	}

	function Panel() {
		var state = useState({ fixes: [], fills: [], meta: null, note: '', media: '' });
		var data = state[0];
		var setData = state[1];

		function refresh() {
			var text = documentText();
			var selected = blockText(selectedBlock()) || text;
			var fixes = window.StanPressAI.autocorrect(selected, knowledge().vocab)
				.map(function (s) {
					return {
						label: (s.kind === 'grammar' ? 'Grammar: ' : 'Spelling: ') +
							'“' + s.original + '” → “' + s.replacement + '”',
						detail: s.reason + (s.alternatives && s.alternatives.length
							? ' · also: ' + s.alternatives.join(', ') : ''),
						original: s.original, replacement: s.replacement, kind: s.kind,
					};
				});
			var fills = window.StanPressAI.completions(selected, corpusTexts().concat([text]), 3)
				.map(function (phrase) {
					return { label: 'Continue: “… ' + phrase + '”', phrase: phrase };
				});
			var meta = window.StanPressAI.suggestMeta(text || selected, knowledge().vocab);
			setData({ fixes: fixes, fills: fills, meta: meta, note: '', media: data.media });
		}

		/* Media seam: the user picks an image/audio/video file; the
		 * browser decodes it (createImageBitmap/WebAudio/<video>) and
		 * the ml module analyzes it on-device. Nothing is uploaded. */
		function analyzeMedia(event) {
			var file = event.target.files && event.target.files[0];
			if (!file || !window.StanPressAI.analyzeMediaFile) return;
			setData(Object.assign({}, data, { media: 'Analyzing ' + file.name + '…' }));
			window.StanPressAI.analyzeMediaFile(file, { ocr: true }).then(function (r) {
				var text;
				if (r.kind === 'image') {
					text = r.caption + (r.ocr ? ' OCR-lite: “' + r.ocr.text + '”' : '');
				} else if (r.kind === 'audio') {
					text = r.analysis.durationSec.toFixed(2) + 's audio at ' +
						r.analysis.sampleRate + ' Hz, RMS ' + r.analysis.rms.toFixed(3) +
						', ' + r.analysis.segments.length + ' voiced segment(s)' +
						(r.analysis.medianPitchHz
							? ', median pitch ' + r.analysis.medianPitchHz.toFixed(0) + ' Hz' : '') +
						'. (No transcription: no ASR in the pseudo tier.)';
				} else {
					text = r.analysis.frames + ' frames, mean motion ' +
						r.analysis.meanMotion.toFixed(1) + ', scene cuts before frame(s) ' +
						(r.analysis.sceneCuts.join(', ') || 'none') + '.';
				}
				setData(Object.assign({}, data, { media: text }));
			}, function (err) {
				setData(Object.assign({}, data, { media: 'Could not analyze: ' + err.message }));
			});
		}

		return el('div', { style: { padding: '12px' } },
			el('p', null, persona().personaName + ' — client-side Chimera+Pseudo-AI.' +
				(persona().personaVoice ? ' Voice: ' + persona().personaVoice : '') +
				' Suggestions are never applied without your Accept.'),
			/* Fixed disclosures (non-removable, same wording as the
			 * chat page/widget/settings): persona renames keep them. */
			el('p', { className: 'stanpress-ai-disclosure' },
				persona().personaName + ' is an Educational AI Technology ' +
				'developed by STANBEYOND / The Stanley Garland Institute.'),
			el('p', { className: 'stanpress-ai-privacy-disclosure' },
				persona().personaName + ' runs locally in your browser. ' +
				'Your personal Knowledge Packs and chats stay on your device — ' +
				'the website you are visiting never harvests them to improve ' +
				'this AI or to help build other AI.'),
			el('button', {
				type: 'button', className: 'components-button is-primary',
				onClick: refresh,
			}, 'Check writing'),
			data.note ? el('p', { role: 'status' }, data.note) : null,
			el('h3', null, 'Autocorrect'),
			el(SuggestionList, {
				items: data.fixes,
				emptyText: 'Run “Check writing” — spelling/grammar fixes for the selected block appear here.',
				onAccept: function (item) {
					var ok = item.kind === 'grammar'
						? replaceInSelected(item.original, item.replacement) || appendFallback(item)
						: replaceInSelected(item.original, item.replacement);
					setData(Object.assign({}, data, {
						fixes: data.fixes.filter(function (f) { return f !== item; }),
						note: ok ? 'Applied.' : 'Select the block containing that text, then Accept again.',
					}));
				},
				onDismiss: function (item) {
					setData(Object.assign({}, data, {
						fixes: data.fixes.filter(function (f) { return f !== item; }),
					}));
				},
			}),
			el('h3', null, 'Autofill'),
			el(SuggestionList, {
				items: data.fills,
				emptyText: 'Continuations learned from your site appear here.',
				onAccept: function (item) {
					var ok = appendToSelected(item.phrase);
					setData(Object.assign({}, data, {
						fills: data.fills.filter(function (f) { return f !== item; }),
						note: ok ? 'Inserted.' : 'Select a paragraph block first.',
					}));
				},
				onDismiss: function (item) {
					setData(Object.assign({}, data, {
						fills: data.fills.filter(function (f) { return f !== item; }),
					}));
				},
			}),
			data.meta ? el('div', null,
				el('h3', null, 'Suggestions'),
				data.meta.title ? el('p', null, 'Title: ', el('strong', null, data.meta.title), ' ',
					el('button', {
						type: 'button', className: 'components-button is-secondary is-small',
						onClick: function () {
							wp.data.dispatch('core/editor').editPost({ title: data.meta.title });
							setData(Object.assign({}, data, { note: 'Title set.' }));
						},
					}, 'Use title')) : null,
				data.meta.tags.length ? el('p', null, 'Tags: ' + data.meta.tags.join(', ')) : null,
				data.meta.headings.length ? el('p', null, 'Headings: ' + data.meta.headings.join(' · ')) : null,
				data.meta.summary ? el('p', null, 'Summary: ' + data.meta.summary) : null
			) : null,
			el('h3', null, 'Analyze media file'),
			el('p', null, 'Pick an image, audio, or video file. It is decoded ' +
				'and analyzed in your browser — never uploaded.'),
			el('input', {
				type: 'file', accept: 'image/*,audio/*,video/*',
				'aria-label': 'Analyze a media file', onChange: analyzeMedia,
			}),
			data.media ? el('p', { role: 'status' }, data.media) : null);
	}
	/* Grammar fix could not be applied to the selected block (the original
	 * text is not there, or the block has no editable text attribute).
	 * Fallback, in order: (1) find the original text in any other block and
	 * replace it there; (2) insert the corrected text as a new paragraph
	 * block right after the selected block (or at the end of the document
	 * when nothing is selected); (3) append it to the selected block.
	 * Only runs on an explicit Accept click, like every other suggestion. */
	function escapeHtml(text) {
		return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;')
			.replace(/>/g, '&gt;');
	}
	function appendFallback(item) {
		if (!item || !item.replacement) return false;
		var select = wp.data.select('core/block-editor');
		var dispatch = wp.data.dispatch('core/block-editor');
		var blocks = select.getBlocks() || [];
		/* (1) Replace the original wherever it actually lives. */
		if (item.original) {
			for (var i = 0; i < blocks.length; i++) {
				var attrs = blocks[i].attributes || {};
				var key = attrs.content != null ? 'content'
					: (attrs.value != null ? 'value'
					: (attrs.caption != null ? 'caption' : null));
				if (!key) continue;
				var current = String(attrs[key]);
				if (current.indexOf(item.original) === -1) continue;
				dispatch.updateBlockAttributes(blocks[i].clientId,
					makeAttrs(key, current.split(item.original)
						.join(item.replacement)));
				return true;
			}
		}
		/* (2) Insert the corrected text as its own paragraph block. */
		if (wp.blocks && wp.blocks.createBlock && dispatch.insertBlock) {
			var paragraph = wp.blocks.createBlock('core/paragraph', {
				content: escapeHtml(item.replacement),
			});
			var selected = selectedBlock();
			var index = selected
				? blocks.findIndex(function (b) {
					return b.clientId === selected.clientId;
				}) : -1;
			if (index >= 0) dispatch.insertBlock(paragraph, index + 1);
			else dispatch.insertBlock(paragraph);
			return true;
		}
		/* (3) Last resort: append to the selected block. */
		return appendToSelected(item.replacement);
	}

	registerPlugin('stanpress-ai', {
		render: function () {
			return el(PluginSidebar, {
				name: 'stanpress-ai',
				title: persona().personaName,
				icon: 'superhero-alt',
			}, el(Panel));
		},
	});
})();
