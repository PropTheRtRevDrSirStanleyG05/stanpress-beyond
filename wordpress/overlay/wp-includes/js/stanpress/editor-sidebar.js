/**
 * StanPress Beyond — Gutenberg sidebar (WordPress core overlay).
 *
 * Plain JS, no build step: enqueued from core
 * (wp-includes/stanpress/class-stanpress.php) and built only on wp.*
 * globals — wp.plugins.registerPlugin, wp.editor.PluginSidebar (with a
 * wp.editPost fallback for older cores), wp.element, wp.components,
 * wp.data, wp.blocks, wp.apiFetch.
 *
 * Talks to the stanpress/v1 REST namespace and to the Tauri host via
 * window.postMessage ({ source: 'stanpress', type: 'stanpress:...' }).
 * The host listens for 'stanpress:export' / 'stanpress:publish-request'
 * and can send 'stanpress:media-inserted' back in.
 *
 * Copyright (C) 2026 Stanley Garland
 * GPL-2.0-or-later. See wordpress/README.md.
 */
( function () {
	'use strict';

	var wp = window.wp || {};
	if ( ! wp.plugins || ! wp.element || ! wp.components || ! wp.apiFetch ) {
		return;
	}
	var PluginSidebar =
		( wp.editor && wp.editor.PluginSidebar ) ||
		( wp.editPost && wp.editPost.PluginSidebar );
	if ( ! PluginSidebar ) {
		return;
	}

	var el = wp.element.createElement;
	var useState = wp.element.useState;
	var useEffect = wp.element.useEffect;
	var PanelBody = wp.components.PanelBody;
	var TextControl = wp.components.TextControl;
	var TextareaControl = wp.components.TextareaControl;
	var Button = wp.components.Button;
	var Notice = wp.components.Notice;
	var Spinner = wp.components.Spinner;
	var __ = ( wp.i18n && wp.i18n.__ ) || function ( s ) { return s; };

	var config = window.StanPressConfig || {};
	var NS = '/' + ( config.restNamespace || 'stanpress/v1' );

	// StanPress "S" badge (assets/logo.svg geometry): navy disc, white
	// ring + serif-slabbed S, amber arc segment. Used as the sidebar /
	// plugin icon so Gutenberg carries the S, not a generic dashicon.
	function stanpressIcon() {
		return el(
			'svg',
			{ viewBox: '0 0 100 100', width: 24, height: 24, 'aria-hidden': true, focusable: false },
			el( 'circle', { cx: 50, cy: 50, r: 49, fill: '#12244d' } ),
			el( 'circle', { cx: 50, cy: 50, r: 41.5, fill: 'none', stroke: '#f5f7fc', strokeWidth: 4.5 } ),
			el( 'path', {
				d: 'M82.70 24.45 A41.5 41.5 0 0 1 88.48 65.55',
				fill: 'none', stroke: '#ffb020', strokeWidth: 4.5, strokeLinecap: 'round',
			} ),
			el(
				'g',
				{ fill: 'none', stroke: '#f5f7fc', strokeLinecap: 'butt' },
				el( 'path', { d: 'M58.32 23.62 A14.5 14.5 0 1 0 57.25 48.06', strokeWidth: 10.5 } ),
				el( 'path', { d: 'M42.75 51.94 A14.5 14.5 0 1 1 41.68 76.38', strokeWidth: 10.5 } ),
				el( 'path', { d: 'M54.59 28.94 L62.05 18.30', strokeWidth: 3.5 } ),
				el( 'path', { d: 'M45.41 71.06 L37.95 81.70', strokeWidth: 3.5 } )
			)
		);
	}

	function api( path, options ) {
		return wp.apiFetch( Object.assign( { path: NS + path }, options || {} ) );
	}

	function postToHost( type, payload ) {
		var message = Object.assign( { source: 'stanpress', type: type }, payload || {} );
		if ( window.parent && window.parent !== window ) {
			window.parent.postMessage( message, '*' );
		}
		window.dispatchEvent( new window.CustomEvent( type, { detail: message } ) );
	}

	function currentPageId() {
		if ( ! wp.data ) {
			return 0;
		}
		var editor = wp.data.select( 'core/editor' );
		return editor && editor.getCurrentPostId ? editor.getCurrentPostId() : 0;
	}

	function StanPressSidebar() {
		var pageState = useState( null );
		var page = pageState[ 0 ];
		var setPage = pageState[ 1 ];
		var pathState = useState( '' );
		var path = pathState[ 0 ];
		var setPath = pathState[ 1 ];
		var injectionState = useState( { css: '', js_head: '', js_footer: '' } );
		var injection = injectionState[ 0 ];
		var setInjection = injectionState[ 1 ];
		var mediaUrlState = useState( '' );
		var mediaUrl = mediaUrlState[ 0 ];
		var setMediaUrl = mediaUrlState[ 1 ];
		var statusState = useState( '' );
		var status = statusState[ 0 ];
		var setStatus = statusState[ 1 ];
		var busyState = useState( false );
		var busy = busyState[ 0 ];
		var setBusy = busyState[ 1 ];
		// Remote featured image (pure IA hotlink, no attachment).
		var featuredState = useState( null );
		var featured = featuredState[ 0 ];
		var setFeatured = featuredState[ 1 ];
		var featuredUrlState = useState( '' );
		var featuredUrl = featuredUrlState[ 0 ];
		var setFeaturedUrl = featuredUrlState[ 1 ];
		var featuredAltState = useState( '' );
		var featuredAlt = featuredAltState[ 0 ];
		var setFeaturedAlt = featuredAltState[ 1 ];

		useEffect( function () {
			var id = currentPageId();
			if ( id ) {
				api( '/pages/' + id + '/blocks' )
					.then( function ( state ) {
						setPage( state );
						setPath( state.path || '' );
					} )
					.catch( function () { setStatus( __( 'Could not load page state.', 'stanpress' ) ); } );
			}
			api( '/assets/injection' )
				.then( setInjection )
				.catch( function () { /* Injection store is optional in the sidebar. */ } );
			if ( id ) {
				api( '/featured-image?post_id=' + id )
					.then( applyFeatured )
					.catch( function () { /* Featured section stays empty. */ } );
			}
			// IA media browser sets/clears the remote featured image
			// from the media modal; refresh this section when it does.
			function onRemoteThumbnailChanged( event ) {
				if ( event.detail && event.detail.post_id === currentPageId() ) {
					applyFeatured( event.detail );
				}
			}
			window.addEventListener(
				'stanpress:remote-thumbnail-changed', onRemoteThumbnailChanged
			);
			return function () {
				window.removeEventListener(
					'stanpress:remote-thumbnail-changed', onRemoteThumbnailChanged
				);
			};
		}, [] );

		function applyFeatured( state ) {
			setFeatured( state );
			setFeaturedUrl( state.remote_url || '' );
			setFeaturedAlt( state.remote_alt || '' );
		}

		function syncEditorFeatured( state ) {
			if ( wp.data && wp.data.dispatch ) {
				wp.data.dispatch( 'core/editor' ).editPost( {
					featured_media: state.is_remote ? 0 : state.attachment_id,
					meta: {
						_stanpress_thumbnail_url: state.remote_url || '',
						_stanpress_thumbnail_alt: state.remote_alt || '',
					},
				} );
			}
		}

		function saveFeatured() {
			var id = currentPageId();
			if ( ! id || ! featuredUrl ) {
				return;
			}
			run(
				__( 'Featured image hotlink saved.', 'stanpress' ),
				api( '/featured-image', {
					method: 'POST',
					data: { post_id: id, url: featuredUrl, alt: featuredAlt },
				} ).then( function ( state ) {
					applyFeatured( state );
					syncEditorFeatured( state );
					return state;
				} )
			).catch( function () {} );
		}

		function clearFeatured() {
			var id = currentPageId();
			if ( ! id ) {
				return;
			}
			run(
				__( 'Remote featured image removed.', 'stanpress' ),
				api( '/featured-image', {
					method: 'DELETE',
					data: { post_id: id },
				} ).then( function ( state ) {
					applyFeatured( state );
					syncEditorFeatured( state );
					return state;
				} )
			).catch( function () {} );
		}

		function run( label, promise ) {
			setBusy( true );
			setStatus( '' );
			return promise
				.then( function ( result ) {
					setStatus( label );
					return result;
				} )
				.catch( function ( error ) {
					setStatus( ( error && error.message ) || __( 'Request failed.', 'stanpress' ) );
					throw error;
				} )
				.finally( function () { setBusy( false ); } );
		}

		function savePath() {
			var id = currentPageId();
			if ( ! id ) {
				return;
			}
			run(
				__( 'Static path saved.', 'stanpress' ),
				api( '/pages/' + id + '/blocks', {
					method: 'POST',
					data: { path: path },
				} ).then( setPage )
			).catch( function () {} );
		}

		function saveInjection() {
			run(
				__( 'CSS/JS injection saved.', 'stanpress' ),
				api( '/assets/injection', { method: 'POST', data: injection } ).then( setInjection )
			).catch( function () {} );
		}

		function exportPage() {
			var id = currentPageId();
			if ( ! id ) {
				return;
			}
			run(
				__( 'Exported — sent to the StanPress app.', 'stanpress' ),
				api( '/pages/' + id + '/export?document=1' ).then( function ( exported ) {
					postToHost( 'stanpress:export', { page: exported } );
					return exported;
				} )
			).catch( function () {} );
		}

		function insertRemoteMedia() {
			if ( ! mediaUrl ) {
				return;
			}
			// Direct hotlink block, no media-library import: the file stays
			// wherever the URL points (archive.org for IA media).
			var filename = mediaUrl.split( '/' ).pop().split( '?' )[ 0 ];
			var ext = ( filename.split( '.' ).pop() || '' ).toLowerCase();
			var block = null;
			if ( wp.blocks ) {
				if ( [ 'jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'svg' ].indexOf( ext ) !== -1 ) {
					block = wp.blocks.createBlock( 'core/image', {
						url: mediaUrl,
						alt: '',
						sizeSlug: 'full',
						linkDestination: 'none',
					} );
				} else if ( [ 'mp4', 'webm', 'ogv', 'mov', 'm4v' ].indexOf( ext ) !== -1 ) {
					block = wp.blocks.createBlock( 'core/video', { src: mediaUrl } );
				} else if ( [ 'mp3', 'ogg', 'oga', 'wav', 'flac', 'm4a', 'opus' ].indexOf( ext ) !== -1 ) {
					block = wp.blocks.createBlock( 'core/audio', { src: mediaUrl } );
				} else if ( ext === 'pdf' ) {
					block = wp.blocks.createBlock( 'core/file', {
						href: mediaUrl,
						fileName: decodeURIComponent( filename ),
						textLinkHref: mediaUrl,
					} );
				} else {
					var link = document.createElement( 'a' );
					link.href = mediaUrl;
					link.textContent = decodeURIComponent( filename ) || mediaUrl;
					block = wp.blocks.createBlock( 'core/paragraph', {
						content: link.outerHTML,
					} );
				}
			}
			if ( block && wp.data ) {
				wp.data.dispatch( 'core/block-editor' ).insertBlocks( block );
				setMediaUrl( '' );
				setStatus( __( 'Media inserted as a hotlink.', 'stanpress' ) );
			} else {
				setStatus( __( 'Could not insert that media here.', 'stanpress' ) );
			}
		}

		var profile = config.siteProfile || {};
		var repoLabel = profile.repo_owner && profile.repo_name
			? profile.repo_owner + '/' + profile.repo_name + ' (' + ( profile.branch || 'main' ) + ')'
			: __( 'No GitHub repo connected yet — connect one in the StanPress app.', 'stanpress' );

		return el(
			PluginSidebar,
			{ name: 'stanpress-sidebar', title: __( 'StanPress Beyond', 'stanpress' ), icon: stanpressIcon() },
			el(
				PanelBody,
				{ title: __( 'Static site', 'stanpress' ), initialOpen: true },
				el( 'p', null, repoLabel ),
				page
					? el( 'p', null, __( 'Page:', 'stanpress' ) + ' ' + page.title )
					: el( Spinner, null ),
				el( TextControl, {
					label: __( 'Static path in repo', 'stanpress' ),
					value: path,
					onChange: setPath,
					help: __( 'Where this page publishes, e.g. about.html', 'stanpress' ),
				} ),
				el(
					Button,
					{ variant: 'secondary', onClick: savePath, disabled: busy || ! page },
					__( 'Save path', 'stanpress' )
				),
				' ',
				el(
					Button,
					{ variant: 'primary', onClick: exportPage, disabled: busy || ! page },
					__( 'Export HTML', 'stanpress' )
				),
				' ',
				el(
					Button,
					{
						variant: 'secondary',
						disabled: busy,
						onClick: function () {
							postToHost( 'stanpress:publish-request', { pageId: currentPageId(), path: path } );
							setStatus( __( 'Publish requested in the StanPress app.', 'stanpress' ) );
						},
					},
					__( 'Publish via app', 'stanpress' )
				)
			),
			el(
				PanelBody,
				{ title: __( 'Media (Internet Archive)', 'stanpress' ), initialOpen: false },
				el( TextControl, {
					label: __( 'Remote media URL', 'stanpress' ),
					value: mediaUrl,
					onChange: setMediaUrl,
					placeholder: 'https://archive.org/download/…',
					help: __( 'Inserts the file as a hotlink block. Nothing is imported into the media library.', 'stanpress' ),
				} ),
				el(
					Button,
					{ variant: 'secondary', onClick: insertRemoteMedia, disabled: busy || ! mediaUrl },
					__( 'Insert media', 'stanpress' )
				),
				' ',
				el(
					Button,
					{
						variant: 'primary',
						disabled: busy,
						onClick: function () {
							if ( window.StanPressIaMedia && window.StanPressIaMedia.open ) {
								window.StanPressIaMedia.open();
							} else {
								setStatus( __( 'Internet Archive browser is not loaded in this editor yet — open the media browser from an image block instead.', 'stanpress' ) );
							}
						},
					},
					__( 'Browse Internet Archive', 'stanpress' )
				),
				el(
					'p',
					null,
					__( 'Browse or upload to your Internet Archive account and hotlink it here. Local media stays in the media browser Upload files / Media Library tabs.', 'stanpress' )
				)
			),
			el(
				PanelBody,
				{ title: __( 'Featured image (hotlink)', 'stanpress' ), initialOpen: false },
				featured && featured.is_remote
					? el(
						'div',
						null,
						el( 'img', {
							src: featured.remote_url,
							alt: featured.remote_alt || '',
							style: { maxWidth: '100%', height: 'auto', display: 'block' },
						} ),
						el(
							'p',
							null,
							__( 'Remote featured image — hotlinked, no media-library attachment. It is used for og:image / twitter:image in the static export.', 'stanpress' )
						)
					)
					: el(
						'p',
						null,
						featured && featured.attachment_id
							? __( 'A local featured image is set. Saving a hotlink below replaces it (the local file stays in the Media Library).', 'stanpress' )
							: __( 'No remote featured image. Pick one from your Internet Archive uploads, or paste a hotlink URL — no attachment is created either way.', 'stanpress' )
					),
				el( TextControl, {
					label: __( 'Featured image URL', 'stanpress' ),
					value: featuredUrl,
					onChange: setFeaturedUrl,
					placeholder: 'https://archive.org/download/…',
				} ),
				el( TextControl, {
					label: __( 'Alt text', 'stanpress' ),
					value: featuredAlt,
					onChange: setFeaturedAlt,
				} ),
				el(
					Button,
					{ variant: 'secondary', onClick: saveFeatured, disabled: busy || ! featuredUrl },
					__( 'Save featured image', 'stanpress' )
				),
				' ',
				el(
					Button,
					{
						variant: 'primary',
						disabled: busy,
						onClick: function () {
							if ( window.StanPressIaMedia && window.StanPressIaMedia.openFeaturedImage ) {
								window.StanPressIaMedia.openFeaturedImage();
							} else {
								setStatus( __( 'Internet Archive browser is not loaded in this editor yet — open the media browser from an image block instead.', 'stanpress' ) );
							}
						},
					},
					__( 'Browse Internet Archive', 'stanpress' )
				),
				featured && featured.is_remote
					? el(
						'p',
						null,
						el(
							Button,
							{ variant: 'link', isDestructive: true, onClick: clearFeatured, disabled: busy },
							__( 'Remove remote featured image', 'stanpress' )
						)
					)
					: null
			),
			el(
				PanelBody,
				{ title: __( 'Site CSS / JS', 'stanpress' ), initialOpen: false },
				el( TextareaControl, {
					label: __( 'CSS', 'stanpress' ),
					value: injection.css,
					rows: 6,
					onChange: function ( css ) {
						setInjection( Object.assign( {}, injection, { css: css } ) );
					},
				} ),
				el( TextareaControl, {
					label: __( 'JavaScript (head)', 'stanpress' ),
					value: injection.js_head,
					rows: 4,
					onChange: function ( jsHead ) {
						setInjection( Object.assign( {}, injection, { js_head: jsHead } ) );
					},
				} ),
				el( TextareaControl, {
					label: __( 'JavaScript (footer)', 'stanpress' ),
					value: injection.js_footer,
					rows: 4,
					onChange: function ( jsFooter ) {
						setInjection( Object.assign( {}, injection, { js_footer: jsFooter } ) );
					},
				} ),
				el(
					Button,
					{ variant: 'secondary', onClick: saveInjection, disabled: busy },
					__( 'Save CSS/JS', 'stanpress' )
				)
			),
			status
				? el( Notice, { status: 'info', isDismissible: false }, status )
				: null
		);
	}

	wp.plugins.registerPlugin( 'stanpress-sidebar', {
		render: StanPressSidebar,
		icon: stanpressIcon(),
	} );
} )();
