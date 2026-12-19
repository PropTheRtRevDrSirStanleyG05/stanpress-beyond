/**
 * StanPress AI editor assistance (Gutenberg sidebar).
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
		var next = current.split(original).join(replacement);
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
			block.clientId, { content: String(attrs.content) + sep + text });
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
		var state = useState({ fixes: [], fills: [], meta: null, note: '' });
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
			setData({ fixes: fixes, fills: fills, meta: meta, note: '' });
		}

		return el('div', { style: { padding: '12px' } },
			el('p', null, 'Client-side Chimera+Pseudo-AI. Suggestions are never applied without your Accept.'),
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
			) : null);
	}
	function appendFallback() { return false; }

	registerPlugin('stanpress-ai', {
		render: function () {
			return el(PluginSidebar, {
				name: 'stanpress-ai',
				title: 'StanPress AI',
				icon: 'superhero-alt',
			}, el(Panel));
		},
	});
})();
