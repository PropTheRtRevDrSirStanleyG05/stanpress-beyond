/* Orion-Synthexis widget loader (standard WordPress).
 * The ONLY script enqueued on frontend pages: renders the Ask
 * button and, on first interaction, fetches the knowledge+config
 * payload and loads the engine. Engine + knowledge index are
 * never in the default page payload. Disclosures ship in the
 * bootstrap and render inside the opened panel (engine chat);
 * the loader button itself carries the educational disclosure
 * in its accessible name. */
(function (global) {
	'use strict';
	var boot = global.STANPRESS_AI_BOOT || {};
	var persona = String(boot.personaName || 'Orion-Synthexis');
	var state = 'idle'; // idle | loading | ready | error

	function makeFab(doc) {
		var fab = doc.createElement('button');
		fab.type = 'button';
		fab.className = 'spai-fab spai-loader-fab';
		fab.textContent = 'Ask ' + persona;
		fab.setAttribute('aria-haspopup', 'dialog');
		fab.setAttribute('aria-label', 'Ask ' + persona +
			'. ' + persona + ' is an Educational AI Technology ' +
			'developed by STANBEYOND / The Stanley Garland Institute. ' +
			'Runs locally in your browser; your Knowledge Packs and ' +
			'chats are never harvested by this website.');
		fab.style.cssText = 'position:fixed;right:16px;bottom:16px;' +
			'z-index:99999;border:0;border-radius:999px;padding:12px 18px;' +
			'background:#14213d;color:#fff;font:600 14px system-ui,sans-serif;' +
			'cursor:pointer;box-shadow:0 6px 24px rgba(0,0,0,.25)';
		return fab;
	}

	function loadEngine(doc) {
		return new Promise(function (resolve, reject) {
			var script = doc.createElement('script');
			script.src = boot.engineUrl;
			script.onload = function () { resolve(true); };
			script.onerror = function () {
				reject(new Error('engine failed to load'));
			};
			doc.head.appendChild(script);
		});
	}

	/* First interaction: fetch payload (knowledge + config),
	 * publish globals the engine reads, load engine, then open
	 * the real widget panel and remove the loader button. Any
	 * failure restores the button for retry — never a dead FAB. */
	function activate(fab, doc, fetchFn) {
		if (state === 'loading' || state === 'ready') return Promise.resolve(state);
		state = 'loading';
		fab.disabled = true;
		fab.textContent = 'Loading ' + persona + '…';
		fab.setAttribute('aria-busy', 'true');
		return fetchFn(boot.payloadUrl, { credentials: 'same-origin' })
			.then(function (r) {
				if (!r.ok) throw new Error('payload HTTP ' + r.status);
				return r.json();
			})
			.then(function (payload) {
				if (!payload || !payload.knowledge || !payload.config) {
					throw new Error('payload malformed');
				}
				global.STANPRESS_AI_KNOWLEDGE = payload.knowledge;
				global.STANPRESS_AI_CONFIG = payload.config;
				return loadEngine(doc);
			})
			.then(function () {
				/* Engine autoInit mounts on DOMContentLoaded or a
				 * deferred tick; wait briefly for its FAB, open the
				 * panel, and hand focus to the chat input. */
				return new Promise(function (resolve) {
					var tries = 0;
					(function poll() {
						var real = doc.querySelector('.spai-fab:not(.spai-loader-fab)');
						if (real) {
							state = 'ready';
							fab.remove();
							real.click();
							resolve('ready');
						} else if (++tries > 100) {
							resolve('ready-no-widget');
						} else {
							setTimeout(poll, 50);
						}
					})();
				});
			})
			.catch(function (err) {
				state = 'error';
				fab.disabled = false;
				fab.removeAttribute('aria-busy');
				fab.textContent = 'Ask ' + persona + ' (retry)';
				fab.title = 'Could not load: ' + (err && err.message || err);
				return 'error';
			});
	}

	function init(doc, fetchFn) {
		doc = doc || global.document;
		if (!doc || !doc.body || !boot.engineUrl || !boot.payloadUrl) return null;
		if (doc.querySelector('.spai-loader-fab')) return null;
		var fab = makeFab(doc);
		fab.addEventListener('click', function () {
			activate(fab, doc, fetchFn || global.fetch.bind(global));
		});
		doc.body.appendChild(fab);
		return fab;
	}

	var api = { init: init, activate: activate, makeFab: makeFab,
		state: function () { return state; } };
	global.StanPressAILoader = api;
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	if (typeof document !== 'undefined') {
		if (document.readyState === 'loading') {
			document.addEventListener('DOMContentLoaded', function () { init(); });
		} else {
			init();
		}
	}
})(typeof window !== 'undefined' ? window : globalThis);
