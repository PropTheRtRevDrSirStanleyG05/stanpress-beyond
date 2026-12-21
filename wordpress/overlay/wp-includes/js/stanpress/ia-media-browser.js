/**
 * StanPress Beyond — Internet Archive tab in the WordPress media browser
 * (WordPress core overlay).
 *
 * Stanley (2026-12-19): "The WordPress media browser should also be able
 * to hook into your Internet Archive Account so you can easily hotlink
 * already uploaded media without reuploading it."
 *
 * How it hooks in (verified against WP 7.2 core):
 * - Enqueued from core on `wp_enqueue_media` (class-stanpress.php), so it
 *   is present wherever the media modal is: Gutenberg image/video/audio/
 *   gallery/featured-image flows (all extend wp.media.view.MediaFrame.
 *   Select or .Post in @wordpress/media-utils), classic Add Media, and
 *   wp-admin media screens.
 * - Adds an "Internet Archive" router tab next to Upload files / Media
 *   Library by wrapping MediaFrame.Select.prototype.browseRouter +
 *   bindHandlers (subclasses call the Select implementations, so one
 *   hook covers every frame).
 *
 * Account hookup: the StanPress host app owns the IA session (S3 keys
 * stored in the device's secure credential store). This script asks the host over postMessage
 * ({source:'stanpress-ia-media'}) to list the account's uploads/files;
 * the host makes the archive.org requests and replies with metadata +
 * public https://archive.org/download/<id>/<file> hotlink URLs only.
 * S3 keys never enter this page. Signed out -> the tab says so and
 * offers to open the host Media screen; no dead UI.
 *
 * Insert: pure hotlink only, in EVERY flow (Stanley, 2026-12-19) —
 * nothing is uploaded, imported, or registered as a WordPress
 * attachment. Single-media frames get a selection model with no
 * attachment id, so Gutenberg inserts core/image|video|audio with the
 * archive.org URL. Gallery frames get no-id selection models too, so
 * core/gallery inner core/image blocks carry url+alt and no id
 * (multi-select via the checkboxes in the file list). The
 * featured-image flow saves the hotlink URL to the current post's
 * _stanpress_thumbnail_url/_alt meta via POST
 * stanpress/v1/featured-image and closes without touching
 * featured_media (core featured_media stays 0; the StanPress sidebar
 * shows/manages the remote featured image).
 *
 * Copyright (C) 2026 Stanley Garland
 * GPL-2.0-or-later. See wordpress/README.md.
 */
( function () {
	'use strict';

	var wp = window.wp || {};
	if ( ! wp.media || ! wp.media.view || ! wp.media.view.MediaFrame || ! wp.media.view.MediaFrame.Select ) {
		return;
	}
	if ( window.StanPressIaMedia ) {
		return; // Already installed (script enqueued twice).
	}

	var __ = ( wp.i18n && wp.i18n.__ ) || function ( s ) { return s; };
	var config = window.StanPressIaConfig || {};
	var REST_NS = '/' + ( config.restNamespace || 'stanpress/v1' );
	var BRIDGE_SOURCE = 'stanpress-ia-media';
	var CONTENT_MODE = 'stanpressIa';

	/* ------------------------------------------------ host bridge */

	var bridgeSeq = 0;
	var bridgePending = {};

	window.addEventListener( 'message', function ( event ) {
		var data = event.data;
		if ( ! data || data.source !== BRIDGE_SOURCE || data.type !== 'response' ) {
			return;
		}
		var pending = bridgePending[ data.id ];
		if ( ! pending ) {
			return;
		}
		delete bridgePending[ data.id ];
		window.clearTimeout( pending.timer );
		pending.resolve( data );
	} );

	function bridgeRequest( type, payload, timeoutMs ) {
		return new Promise( function ( resolve, reject ) {
			var id = 'ia-' + ( ++bridgeSeq ) + '-' + Date.now();
			var timer = window.setTimeout( function () {
				delete bridgePending[ id ];
				reject( new Error( 'host-timeout' ) );
			}, timeoutMs || 45000 );
			bridgePending[ id ] = { resolve: resolve, timer: timer };
			var message = Object.assign(
				{ source: BRIDGE_SOURCE, type: type, id: id },
				payload || {}
			);
			// The host app is the top window; the Playground remote frame
			// sits between it and this WordPress page. The host validates
			// our origin (bundled Playground loopback) before answering.
			var target = window.top && window.top !== window ? window.top : window.parent;
			if ( ! target || target === window ) {
				window.clearTimeout( timer );
				delete bridgePending[ id ];
				reject( new Error( 'host-timeout' ) );
				return;
			}
			target.postMessage( message, '*' );
		} );
	}

	/* ------------------------------------------------ small helpers */

	function el( tag, className, text ) {
		var node = document.createElement( tag );
		if ( className ) {
			node.className = className;
		}
		if ( text !== undefined && text !== null ) {
			node.textContent = text;
		}
		return node;
	}

	function button( label, className, onClick ) {
		var btn = el( 'button', className || 'button', label );
		btn.type = 'button';
		btn.addEventListener( 'click', onClick );
		return btn;
	}

	function kindLabel( kind ) {
		return {
			image: __( 'Image', 'stanpress' ),
			video: __( 'Video', 'stanpress' ),
			audio: __( 'Audio', 'stanpress' ),
			pdf: __( 'PDF', 'stanpress' ),
			file: __( 'File', 'stanpress' ),
		}[ kind ] || kind;
	}

	function copyText( text, done ) {
		function fallback() {
			var area = el( 'textarea' );
			area.value = text;
			area.style.position = 'fixed';
			area.style.opacity = '0';
			document.body.appendChild( area );
			area.select();
			try {
				document.execCommand( 'copy' );
			} catch ( e ) { /* clipboard unavailable; URL is visible to copy by hand */ }
			area.remove();
			done();
		}
		if ( navigator.clipboard && navigator.clipboard.writeText ) {
			navigator.clipboard.writeText( text ).then( done, fallback );
		} else {
			fallback();
		}
	}

	/* ------------------------------------------------ styles */

	function injectStyles() {
		if ( document.getElementById( 'stanpress-ia-media-styles' ) ) {
			return;
		}
		var style = el( 'style' );
		style.id = 'stanpress-ia-media-styles';
		style.textContent = [
			'.stanpress-ia-browser{position:absolute;inset:0;overflow:auto;padding:16px 20px 24px;box-sizing:border-box;}',
			'.stanpress-ia-head{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px;}',
			'.stanpress-ia-head h2{margin:0;font-size:16px;}',
			'.stanpress-ia-account{color:#50575e;}',
			'.stanpress-ia-search{display:flex;gap:6px;margin-left:auto;}',
			'.stanpress-ia-search input{min-width:200px;}',
			'.stanpress-ia-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;}',
			'.stanpress-ia-card{border:1px solid #dcdcde;border-radius:4px;padding:8px;background:#fff;text-align:left;cursor:pointer;width:100%;}',
			'.stanpress-ia-card:hover,.stanpress-ia-card:focus{border-color:#2271b1;outline:2px solid transparent;box-shadow:0 0 0 1px #2271b1;}',
			'.stanpress-ia-card img{width:100%;height:100px;object-fit:cover;background:#f0f0f1;display:block;border-radius:2px;}',
			'.stanpress-ia-card-title{display:block;font-weight:600;margin-top:6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
			'.stanpress-ia-card-meta{display:block;color:#50575e;font-size:12px;}',
			'.stanpress-ia-pager{display:flex;gap:8px;align-items:center;margin-top:14px;}',
			'.stanpress-ia-file{display:flex;gap:12px;align-items:center;border:1px solid #dcdcde;border-radius:4px;padding:10px;margin-bottom:8px;background:#fff;}',
			'.stanpress-ia-file img,.stanpress-ia-file video{width:96px;height:64px;object-fit:cover;background:#f0f0f1;border-radius:2px;flex:0 0 auto;}',
			'.stanpress-ia-file audio{width:180px;flex:0 0 auto;}',
			'.stanpress-ia-file-main{flex:1 1 auto;min-width:0;}',
			'.stanpress-ia-file-name{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
			'.stanpress-ia-file-meta{color:#50575e;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
			'.stanpress-ia-file-actions{display:flex;gap:6px;flex:0 0 auto;flex-wrap:wrap;}',
			'.stanpress-ia-note{color:#50575e;max-width:560px;}',
			'.stanpress-ia-error{border-left:4px solid #d63638;background:#fcf0f1;padding:10px 12px;margin-bottom:12px;}',
			'.stanpress-ia-status{color:#50575e;padding:12px 0;}',
		].join( '\n' );
		document.head.appendChild( style );
	}

	/* ------------------------------------------------ insert logic */

	function isGalleryStateId( stateId ) {
		return stateId === 'gallery' || stateId === 'gallery-library' ||
			stateId === 'gallery-edit';
	}

	function isFeaturedFrame( frame ) {
		var state = frame.state();
		return ( state && state.id === 'featured-image' ) ||
			( frame.options && frame.options.stanpressMode === 'featured-image' );
	}

	function allowedKinds( frame ) {
		if ( isFeaturedFrame( frame ) ) {
			return [ 'image' ];
		}
		var type = null;
		if ( frame.options ) {
			type = frame.options.mimeType ||
				( frame.options.library && frame.options.library.type ) ||
				null;
		}
		if ( ! type ) {
			return null; // No restriction: every kind inserts.
		}
		var types = Array.isArray( type ) ? type : [ type ];
		var kinds = [];
		types.forEach( function ( t ) {
			var base = String( t ).split( '/' )[ 0 ];
			if ( [ 'image', 'video', 'audio' ].indexOf( base ) !== -1 ) {
				kinds.push( base );
			} else if ( base === 'application' ) {
				kinds.push( 'pdf', 'file' );
			}
		} );
		return kinds.length ? kinds : null;
	}

	function attachmentAttrs( file ) {
		// No id, ever: IA media is a pure hotlink, not an attachment.
		var attrs = {
			url: file.url,
			link: file.url,
			alt: file.alt || '',
			caption: '',
			title: file.title || file.filename,
			filename: file.filename,
			mime: file.mime || 'application/octet-stream',
			type: file.kind === 'pdf' ? 'application' : file.kind,
			subtype: ( file.filename.split( '.' ).pop() || '' ).toLowerCase(),
			sizes: { full: { url: file.url } },
			stanpressIa: {
				identifier: file.identifier,
				filename: file.filename,
				kind: file.kind,
			},
		};
		return attrs;
	}

	function mimeFor( filename ) {
		var ext = ( filename.split( '.' ).pop() || '' ).toLowerCase();
		return {
			jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
			webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml',
			mp4: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime',
			mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac',
			m4a: 'audio/mp4', pdf: 'application/pdf',
		}[ ext ] || 'application/octet-stream';
	}

	/**
	 * The post being edited, in Gutenberg or classic post.php.
	 * Gutenberg: core/editor store. Classic: #post_ID hidden field /
	 * wp.media.view.settings.post.id.
	 */
	function currentPostId() {
		if ( wp.data && wp.data.select ) {
			var editor = wp.data.select( 'core/editor' );
			if ( editor && editor.getCurrentPostId ) {
				var id = editor.getCurrentPostId();
				if ( id ) {
					return id;
				}
			}
		}
		var field = document.getElementById( 'post_ID' );
		if ( field && field.value ) {
			return parseInt( field.value, 10 ) || 0;
		}
		if ( wp.media.view.settings && wp.media.view.settings.post ) {
			return wp.media.view.settings.post.id || 0;
		}
		return 0;
	}

	/**
	 * Reflect a remote featured-image change in the Gutenberg store
	 * (meta + featured_media 0, since there is no attachment) and
	 * notify the StanPress sidebar to refresh its section.
	 */
	function syncEditorRemoteThumbnail( state ) {
		if ( wp.data && wp.data.dispatch && wp.data.select ) {
			var editor = wp.data.select( 'core/editor' );
			if ( editor && editor.getCurrentPostId &&
				editor.getCurrentPostId() === state.post_id ) {
				wp.data.dispatch( 'core/editor' ).editPost( {
					featured_media: 0,
					meta: {
						_stanpress_thumbnail_url: state.remote_url || '',
						_stanpress_thumbnail_alt: state.remote_alt || '',
					},
				} );
			}
		}
		window.dispatchEvent( new window.CustomEvent(
			'stanpress:remote-thumbnail-changed', { detail: state }
		) );
	}

	function notice( message ) {
		if ( wp.data && wp.data.dispatch ) {
			var notices = wp.data.dispatch( 'core/notices' );
			if ( notices && notices.createSuccessNotice ) {
				notices.createSuccessNotice( message, { isDismissible: true } );
			}
		}
	}

	/**
	 * Classic post.php featured-image metabox: show the remote
	 * hotlink + remove control (mirrors the PHP
	 * admin_post_thumbnail_html filter for page loads).
	 */
	function updateClassicThumbnailMetabox( state ) {
		var box = document.querySelector( '#postimagediv .inside' );
		if ( ! box ) {
			return;
		}
		box.innerHTML = '';
		if ( state && state.is_remote ) {
			var p = el( 'p', 'hide-if-no-js' );
			var link = el( 'a' );
			link.href = '#';
			link.id = 'set-post-thumbnail';
			var img = el( 'img' );
			img.src = state.remote_url;
			img.alt = state.remote_alt || '';
			img.style.cssText = 'max-width:100%;height:auto;';
			link.appendChild( img );
			p.appendChild( link );
			box.appendChild( p );
			box.appendChild( el( 'p', 'hide-if-no-js howto',
				__( 'Remote featured image (hotlinked, no media-library attachment). Click the image to replace it with a local one.', 'stanpress' ) ) );
			var removeP = el( 'p', 'hide-if-no-js' );
			var remove = el( 'a', 'stanpress-remove-remote-thumbnail',
				__( 'Remove remote featured image', 'stanpress' ) );
			remove.href = '#';
			remove.setAttribute( 'data-post-id', String( state.post_id ) );
			removeP.appendChild( remove );
			box.appendChild( removeP );
		} else {
			var setP = el( 'p', 'hide-if-no-js' );
			var setLink = el( 'a', null, __( 'Set featured image', 'stanpress' ) );
			setLink.href = '#';
			setLink.id = 'set-post-thumbnail';
			setP.appendChild( setLink );
			box.appendChild( setP );
		}
	}

	/**
	 * Featured image = pure hotlink: save URL+alt to the current
	 * post's remote-thumbnail meta. No attachment is created and
	 * core featured_media is left at 0.
	 */
	function setRemoteFeaturedImage( frame, file, view ) {
		var postId = currentPostId();
		if ( ! postId || ! wp.apiFetch ) {
			view.showError( {
				title: __( 'Could not set the featured image here', 'stanpress' ),
				message: __( 'StanPress could not tell which post is being edited, so the hotlink was not saved.', 'stanpress' ),
				nextStep: __( 'Open the post in the editor and try again, or set the featured image URL in the StanPress sidebar.', 'stanpress' ),
			} );
			return Promise.resolve();
		}
		view.setBusy( true );
		return wp.apiFetch( {
			path: REST_NS + '/featured-image',
			method: 'POST',
			data: { post_id: postId, url: file.url, alt: file.alt || '' },
		} ).then( function ( state ) {
			view.setBusy( false );
			frame.close();
			syncEditorRemoteThumbnail( state );
			updateClassicThumbnailMetabox( state );
			notice( __( 'Featured image set as an Internet Archive hotlink (no media-library attachment). Manage it in the StanPress sidebar.', 'stanpress' ) );
			frame.reset();
		} ).catch( function ( error ) {
			view.setBusy( false );
			view.showError( {
				title: __( 'Could not set the featured image', 'stanpress' ),
				message: ( error && error.message ) ||
					__( 'WordPress could not save the hotlink URL for this post.', 'stanpress' ),
				nextStep: __( 'The file itself is fine on archive.org — try Copy URL and set it in the StanPress sidebar instead.', 'stanpress' ),
			} );
		} );
	}

	function clearRemoteFeaturedImage( postId ) {
		if ( ! postId || ! wp.apiFetch ) {
			return Promise.resolve();
		}
		return wp.apiFetch( {
			path: REST_NS + '/featured-image',
			method: 'DELETE',
			data: { post_id: postId },
		} ).then( function ( state ) {
			syncEditorRemoteThumbnail( state );
			updateClassicThumbnailMetabox( state );
			notice( __( 'Remote featured image removed.', 'stanpress' ) );
		} );
	}

	// Classic metabox remove link (PHP-rendered or JS-rendered above).
	document.addEventListener( 'click', function ( event ) {
		var link = event.target.closest &&
			event.target.closest( '.stanpress-remove-remote-thumbnail' );
		if ( ! link ) {
			return;
		}
		event.preventDefault();
		var postId = parseInt( link.getAttribute( 'data-post-id' ), 10 ) ||
			currentPostId();
		clearRemoteFeaturedImage( postId );
	} );

	/**
	 * Gallery insert: no-id selection models, so core/gallery inner
	 * core/image blocks carry url+alt and no attachment id.
	 */
	function insertGalleryFiles( frame, files ) {
		var state = frame.state();
		var selection = state.get( 'selection' );
		files.forEach( function ( file ) {
			file.mime = mimeFor( file.filename );
		} );
		selection.add( files.map( function ( file ) {
			return new wp.media.model.Attachment( attachmentAttrs( file ) );
		} ) );
		frame.close();
		state.trigger( 'update', selection );
		frame.reset();
	}

	function insertFile( frame, file, view ) {
		var state = frame.state();
		var stateId = state ? state.id : '';
		file.mime = mimeFor( file.filename );

		if ( isFeaturedFrame( frame ) ) {
			return setRemoteFeaturedImage( frame, file, view );
		}

		if ( isGalleryStateId( stateId ) ) {
			insertGalleryFiles( frame, [ file ] );
			return Promise.resolve();
		}

		// Single-media / classic insert: no attachment, pure hotlink.
		var selection = state.get( 'selection' );
		selection.reset( [ new wp.media.model.Attachment( attachmentAttrs( file ) ) ] );
		frame.close();
		// Classic Add Media listens for 'insert'; Gutenberg MediaUpload
		// for 'select'. Fire the one this frame's toolbar would fire.
		state.trigger( stateId === 'insert' ? 'insert' : 'select' );
		if ( frame.options && frame.options.state ) {
			frame.setState( frame.options.state );
		}
		frame.reset();
		return Promise.resolve();
	}

	/* ------------------------------------------------ browser view */

	var IaBrowserView = wp.media.View.extend( {
		className: 'stanpress-ia-browser',

		initialize: function () {
			this.frame = this.options.controller;
			this.state = {
				phase: 'loading', // loading | signed-out | host-missing | items | files | error
				accountLabel: '',
				items: [],
				page: 1,
				rows: 24,
				total: 0,
				search: '',
				item: null,
				files: [],
				hiddenCount: 0,
				error: null,
				busy: false,
				uploading: false,
				keepLocal: false,
				selectedGallery: {}, // url -> file (gallery multi-select)
			};
		},

		render: function () {
			injectStyles();
			this.frame.$el.addClass( 'hide-toolbar' );
			this.paint();
			if ( this.state.phase === 'loading' && ! this._started ) {
				this._started = true;
				this.loadItems( 1 );
			}
			return this;
		},

		setBusy: function ( busy ) {
			this.state.busy = busy;
			this.paint();
		},

		showError: function ( error ) {
			this.state.error = error;
			this.paint();
		},

		loadItems: function ( page ) {
			var self = this;
			this.state.phase = 'loading';
			this.state.error = null;
			this.state.page = page;
			this.paint();
			bridgeRequest( 'list-items', {
				search: this.state.search,
				page: page,
				rows: this.state.rows,
			} ).then( function ( res ) {
				if ( res.signedIn === false ) {
					self.state.phase = 'signed-out';
				} else if ( ! res.ok ) {
					self.state.phase = 'error';
					self.state.error = res.error;
				} else {
					self.state.phase = 'items';
					self.state.items = res.page.items || [];
					self.state.total = res.page.total || 0;
					self.state.page = res.page.page || page;
				}
				self.paint();
			} ).catch( function () {
				self.state.phase = 'host-missing';
				self.paint();
			} );
		},

		loadFiles: function ( item ) {
			var self = this;
			this.state.phase = 'loading';
			this.state.error = null;
			this.state.item = item;
			this.paint();
			bridgeRequest( 'list-files', { identifier: item.identifier } )
				.then( function ( res ) {
					if ( res.signedIn === false ) {
						self.state.phase = 'signed-out';
					} else if ( ! res.ok ) {
						self.state.phase = 'error';
						self.state.error = res.error;
					} else {
						self.state.phase = 'files';
						self.state.files = res.item.files || [];
						self.state.hiddenCount = res.item.hiddenCount || 0;
						if ( res.item.title ) {
							self.state.item = Object.assign( {}, item, { title: res.item.title } );
						}
					}
					self.paint();
				} ).catch( function () {
					self.state.phase = 'host-missing';
					self.paint();
				} );
		},

		paint: function () {
			var root = this.el;
			root.innerHTML = '';
			var s = this.state;
			var self = this;

			var head = el( 'div', 'stanpress-ia-head' );
			head.appendChild( el( 'h2', null, __( 'Internet Archive', 'stanpress' ) ) );
			if ( s.accountLabel ) {
				head.appendChild( el( 'span', 'stanpress-ia-account', s.accountLabel ) );
			}
			if ( s.phase === 'items' || s.phase === 'files' || s.phase === 'error' ) {
				var searchBox = el( 'div', 'stanpress-ia-search' );
				var input = el( 'input' );
				input.type = 'search';
				input.placeholder = __( 'Search your uploads…', 'stanpress' );
				input.setAttribute( 'aria-label', __( 'Search your Internet Archive uploads', 'stanpress' ) );
				input.value = s.search;
				input.addEventListener( 'keydown', function ( event ) {
					if ( event.key === 'Enter' ) {
						event.preventDefault();
						s.search = input.value.trim();
						self.loadItems( 1 );
					}
				} );
				searchBox.appendChild( input );
				searchBox.appendChild( button( __( 'Search', 'stanpress' ), 'button', function () {
					s.search = input.value.trim();
					self.loadItems( 1 );
				} ) );
				head.appendChild( searchBox );
			}
			root.appendChild( head );

			if ( s.error && s.phase !== 'error' ) {
				root.appendChild( this.errorBox( s.error ) );
			}

			if ( s.phase === 'loading' ) {
				root.appendChild( el( 'p', 'stanpress-ia-status',
					__( 'Loading your Internet Archive uploads…', 'stanpress' ) ) );
				return;
			}

			if ( s.phase === 'signed-out' || s.phase === 'host-missing' ) {
				root.appendChild( el( 'p', 'stanpress-ia-note',
						__( 'Connect Internet Archive in StanPress → Media with your S3 keys first, then reopen this tab. Your already-uploaded media will appear here, ready to hotlink without reuploading.', 'stanpress' ) ) );
				if ( s.phase === 'signed-out' ) {
					root.appendChild( button(
						__( 'Open StanPress Media screen', 'stanpress' ),
						'button button-primary',
						function () {
							bridgeRequest( 'open-media-screen', {} ).catch( function () {} );
							self.frame.close();
						}
					) );
				}
				return;
			}

			if ( s.phase === 'error' ) {
				root.appendChild( this.errorBox( s.error ) );
				root.appendChild( button( __( 'Retry', 'stanpress' ), 'button button-primary', function () {
					if ( s.item ) {
						self.loadFiles( s.item );
					} else {
						self.loadItems( s.page );
					}
				} ) );
				return;
			}

			if ( s.phase === 'items' ) {
				this.paintItems( root );
				return;
			}

			if ( s.phase === 'files' ) {
				this.paintFiles( root );
			}
		},

		errorBox: function ( error ) {
			var box = el( 'div', 'stanpress-ia-error' );
			box.setAttribute( 'role', 'alert' );
			var title = ( error && error.title ) || __( 'Internet Archive request failed', 'stanpress' );
			box.appendChild( el( 'strong', null, title ) );
			if ( error && error.message && error.message !== title ) {
				box.appendChild( el( 'p', null, error.message ) );
			}
			if ( error && error.nextStep ) {
				box.appendChild( el( 'p', null, error.nextStep ) );
			}
			return box;
		},

		uploadAndInsert: function ( file ) {
			var self = this;
			if ( ! file || this.state.uploading ) {
				return;
			}
			this.state.uploading = true;
			this.state.error = null;
			this.paint();
			var keepLocal = this.state.keepLocal;
			file.arrayBuffer().then( function ( bytes ) {
				var localCopy = Promise.resolve();
				if ( keepLocal && wp.apiFetch ) {
					// Optional local copy in the Media Library; the insert
					// still hotlinks archive.org either way.
					var form = new window.FormData();
					form.append( 'file', file, file.name );
					localCopy = wp.apiFetch( {
						path: '/wp/v2/media',
						method: 'POST',
						body: form,
					} ).catch( function () {
						self.state.error = {
							title: __( 'Local copy failed', 'stanpress' ),
							message: __( 'The Internet Archive upload still went ahead; only the optional Media Library copy failed.', 'stanpress' ),
							nextStep: '',
						};
					} );
				}
				return localCopy.then( function () {
					return bridgeRequest( 'upload-file', {
						filename: file.name,
						contentType: file.type || '',
						bytes: bytes,
					}, 30 * 60 * 1000 );
				} );
			} ).then( function ( res ) {
				self.state.uploading = false;
				if ( res.signedIn === false ) {
					self.state.phase = 'signed-out';
					self.paint();
					return;
				}
				if ( ! res.ok || ! res.file ) {
					self.state.error = res.error || {
						title: __( 'Upload failed', 'stanpress' ),
						message: '',
						nextStep: __( 'Retry, or upload from StanPress → Media instead.', 'stanpress' ),
					};
					self.paint();
					return;
				}
				// Automatic hotlink insert, no local WP import.
				insertFile( self.frame, res.file, self );
			} ).catch( function () {
				self.state.uploading = false;
				self.state.phase = 'host-missing';
				self.paint();
			} );
		},

		paintUpload: function ( root ) {
			var s = this.state;
			var self = this;
			var box = el( 'div', 'stanpress-ia-upload' );
			box.style.cssText = 'border:2px dashed #c3c4c7;border-radius:4px;padding:14px;margin-bottom:14px;background:#fbfbfc;';
			box.appendChild( el( 'strong', null,
				__( 'Upload new media to Internet Archive', 'stanpress' ) ) );
			box.appendChild( el( 'p', 'stanpress-ia-note',
				__( 'The file uploads to your Internet Archive account and is inserted as an archive.org hotlink automatically — no copy is imported into WordPress unless you tick the box below. Local media stays available in the Upload files / Media Library tabs.', 'stanpress' ) ) );
			var input = el( 'input' );
			input.type = 'file';
			input.accept = 'image/*,video/*,audio/*,.pdf';
			input.setAttribute( 'aria-label',
				__( 'Choose a file to upload to Internet Archive', 'stanpress' ) );
			input.disabled = s.uploading;
			input.addEventListener( 'change', function () {
				if ( input.files && input.files[ 0 ] ) {
					self.uploadAndInsert( input.files[ 0 ] );
				}
			} );
			box.appendChild( input );
			var label = el( 'label' );
			label.style.cssText = 'display:flex;gap:6px;align-items:center;margin-top:8px;';
			var checkbox = el( 'input' );
			checkbox.type = 'checkbox';
			checkbox.checked = s.keepLocal;
			checkbox.addEventListener( 'change', function () {
				s.keepLocal = checkbox.checked;
			} );
			label.appendChild( checkbox );
			label.appendChild( el( 'span', null,
				__( 'Also keep a local copy in the Media Library', 'stanpress' ) ) );
			box.appendChild( label );
			if ( s.uploading ) {
				box.appendChild( el( 'p', 'stanpress-ia-status',
					__( 'Uploading to Internet Archive… keep this open until it inserts.', 'stanpress' ) ) );
			}
			box.addEventListener( 'dragover', function ( event ) {
				event.preventDefault();
			} );
			box.addEventListener( 'drop', function ( event ) {
				event.preventDefault();
				var dropped = event.dataTransfer && event.dataTransfer.files &&
					event.dataTransfer.files[ 0 ];
				if ( dropped ) {
					self.uploadAndInsert( dropped );
				}
			} );
			root.appendChild( box );
		},

		paintItems: function ( root ) {
			var s = this.state;
			var self = this;
			this.paintUpload( root );
			if ( ! s.items.length ) {
				root.appendChild( el( 'p', 'stanpress-ia-note',
					s.search
						? __( 'No uploads match that search. Try a different word, or clear the search to see everything.', 'stanpress' )
						: __( 'No uploads found on this Internet Archive account yet. Upload media in StanPress → Media, and it will appear here for hotlinking.', 'stanpress' ) ) );
				if ( s.search ) {
					root.appendChild( button( __( 'Clear search', 'stanpress' ), 'button', function () {
						s.search = '';
						self.loadItems( 1 );
					} ) );
				}
				return;
			}
			var grid = el( 'div', 'stanpress-ia-grid' );
			s.items.forEach( function ( item ) {
				var card = el( 'button', 'stanpress-ia-card' );
				card.type = 'button';
				card.setAttribute( 'aria-label',
					__( 'Open item:', 'stanpress' ) + ' ' + item.title );
				var img = el( 'img' );
				img.src = item.thumbnailUrl;
				img.alt = '';
				img.loading = 'lazy';
				card.appendChild( img );
				card.appendChild( el( 'span', 'stanpress-ia-card-title', item.title ) );
				var meta = [ item.mediatype, item.identifier ];
				if ( item.publicDate ) {
					meta.push( String( item.publicDate ).slice( 0, 10 ) );
				}
				card.appendChild( el( 'span', 'stanpress-ia-card-meta', meta.join( ' · ' ) ) );
				card.addEventListener( 'click', function () {
					self.loadFiles( item );
				} );
				grid.appendChild( card );
			} );
			root.appendChild( grid );

			var pages = Math.max( 1, Math.ceil( s.total / s.rows ) );
			if ( pages > 1 ) {
				var pager = el( 'div', 'stanpress-ia-pager' );
				var prev = button( __( '← Previous', 'stanpress' ), 'button', function () {
					self.loadItems( s.page - 1 );
				} );
				prev.disabled = s.page <= 1;
				var next = button( __( 'Next →', 'stanpress' ), 'button', function () {
					self.loadItems( s.page + 1 );
				} );
				next.disabled = s.page >= pages;
				pager.appendChild( prev );
				pager.appendChild( el( 'span', null,
					__( 'Page', 'stanpress' ) + ' ' + s.page + ' / ' + pages +
					' · ' + s.total + ' ' + __( 'items', 'stanpress' ) ) );
				pager.appendChild( next );
				root.appendChild( pager );
			}
		},

		paintFiles: function ( root ) {
			var s = this.state;
			var self = this;
			var kinds = allowedKinds( this.frame );
			var stateId = this.frame.state() ? this.frame.state().id : '';
			var featured = isFeaturedFrame( this.frame );
			var gallery = isGalleryStateId( stateId );

			root.appendChild( button( __( '← All uploads', 'stanpress' ), 'button', function () {
				s.item = null;
				self.loadItems( s.page );
			} ) );
			var title = el( 'h3', null, s.item ? s.item.title : '' );
			title.style.margin = '12px 0 4px';
			root.appendChild( title );
			root.appendChild( el( 'p', 'stanpress-ia-note',
				featured
					? __( 'Using a file here sets it as the featured image hotlink for this post — no media-library attachment is created.', 'stanpress' )
					: gallery
						? __( 'Add images to the gallery as archive.org hotlinks — no media-library attachments are created. Tick several images to add them together, or add them one at a time.', 'stanpress' )
						: __( 'Inserting hotlinks the file from archive.org — nothing is uploaded or copied into the media library.', 'stanpress' ) ) );

			if ( ! s.files.length ) {
				root.appendChild( el( 'p', 'stanpress-ia-note',
					__( 'This item has no insertable media files (only Internet Archive bookkeeping files). Pick another item.', 'stanpress' ) ) );
				return;
			}

			s.files.forEach( function ( file ) {
				var row = el( 'div', 'stanpress-ia-file' );
				if ( file.kind === 'image' ) {
					var img = el( 'img' );
					img.src = file.url;
					img.alt = file.alt || '';
					img.loading = 'lazy';
					row.appendChild( img );
				} else if ( file.kind === 'video' ) {
					var video = el( 'video' );
					video.src = file.url;
					video.poster = file.thumbnailUrl;
					video.controls = true;
					video.preload = 'none';
					row.appendChild( video );
				} else if ( file.kind === 'audio' ) {
					var audio = el( 'audio' );
					audio.src = file.url;
					audio.controls = true;
					audio.preload = 'none';
					row.appendChild( audio );
				} else {
					var thumb = el( 'img' );
					thumb.src = file.thumbnailUrl;
					thumb.alt = '';
					thumb.loading = 'lazy';
					row.appendChild( thumb );
				}

				var main = el( 'div', 'stanpress-ia-file-main' );
				main.appendChild( el( 'div', 'stanpress-ia-file-name', file.filename ) );
				main.appendChild( el( 'div', 'stanpress-ia-file-meta',
					[ kindLabel( file.kind ), file.format, file.sizeLabel ].join( ' · ' ) ) );
				main.appendChild( el( 'div', 'stanpress-ia-file-meta', file.url ) );
				row.appendChild( main );

				var actions = el( 'div', 'stanpress-ia-file-actions' );
				var insertLabel = featured
					? __( 'Use as featured image', 'stanpress' )
					: ( gallery
						? __( 'Add to gallery', 'stanpress' )
						: __( 'Insert', 'stanpress' ) );
				var insertBtn = button( insertLabel, 'button button-primary', function () {
					insertFile( self.frame, file, self );
				} );
				if ( kinds && kinds.indexOf( file.kind ) === -1 ) {
					insertBtn.disabled = true;
					insertBtn.title = __( 'This kind of file cannot be inserted here. Copy the URL instead, or open the matching block.', 'stanpress' );
				}
				if ( s.busy ) {
					insertBtn.disabled = true;
				}
				if ( gallery && file.kind === 'image' ) {
					var pickLabel = el( 'label' );
					pickLabel.style.cssText = 'display:flex;gap:6px;align-items:center;';
					var pick = el( 'input' );
					pick.type = 'checkbox';
					pick.className = 'stanpress-ia-gallery-pick';
					pick.checked = Boolean( s.selectedGallery[ file.url ] );
					pick.setAttribute( 'aria-label',
						__( 'Select for gallery:', 'stanpress' ) + ' ' + file.filename );
					( function ( pickedFile, checkbox ) {
						checkbox.addEventListener( 'change', function () {
							if ( checkbox.checked ) {
								s.selectedGallery[ pickedFile.url ] = pickedFile;
							} else {
								delete s.selectedGallery[ pickedFile.url ];
							}
							self.paint();
						} );
					} )( file, pick );
					pickLabel.appendChild( pick );
					pickLabel.appendChild( el( 'span', null, __( 'Select', 'stanpress' ) ) );
					actions.appendChild( pickLabel );
				}
				actions.appendChild( insertBtn );
				var copyBtn = button( __( 'Copy URL', 'stanpress' ), 'button', function () {
					copyText( file.url, function () {
						copyBtn.textContent = __( 'Copied!', 'stanpress' );
						window.setTimeout( function () {
							copyBtn.textContent = __( 'Copy URL', 'stanpress' );
						}, 2000 );
					} );
				} );
				actions.appendChild( copyBtn );
				row.appendChild( actions );
				root.appendChild( row );
			} );

			if ( gallery ) {
				var selected = Object.keys( s.selectedGallery ).map( function ( url ) {
					return s.selectedGallery[ url ];
				} );
				var footer = el( 'div', 'stanpress-ia-pager' );
				var addSelected = button(
					__( 'Add selected to gallery', 'stanpress' ) +
						( selected.length ? ' (' + selected.length + ')' : '' ),
					'button button-primary',
					function () {
						insertGalleryFiles( self.frame, selected );
					}
				);
				addSelected.disabled = ! selected.length || s.busy;
				footer.appendChild( addSelected );
				root.appendChild( footer );
			}

			if ( s.hiddenCount > 0 ) {
				root.appendChild( el( 'p', 'stanpress-ia-note',
					s.hiddenCount + ' ' +
					__( 'Internet Archive bookkeeping file(s) hidden (thumbnails, metadata, torrent).', 'stanpress' ) ) );
			}
		},
	} );

	/* ------------------------------------------------ frame hookup */

	var Select = wp.media.view.MediaFrame.Select;
	var originalBrowseRouter = Select.prototype.browseRouter;
	var originalBindHandlers = Select.prototype.bindHandlers;

	Select.prototype.browseRouter = function ( routerView ) {
		originalBrowseRouter.apply( this, arguments );
		routerView.set( {
			stanpressIa: {
				text: __( 'Internet Archive', 'stanpress' ),
				priority: 60,
			},
		} );
	};

	Select.prototype.bindHandlers = function () {
		originalBindHandlers.apply( this, arguments );
		this.on( 'content:render:' + CONTENT_MODE, function () {
			this.content.set( new IaBrowserView( { controller: this } ).render() );
		}, this );
	};

	/* ------------------------------------------------ sidebar entry */

	function blockForFile( file ) {
		if ( ! wp.blocks ) {
			return null;
		}
		switch ( file.kind ) {
			case 'image':
				return wp.blocks.createBlock( 'core/image', {
					url: file.url,
					alt: file.alt || '',
					sizeSlug: 'full',
					linkDestination: 'none',
				} );
			case 'video':
				return wp.blocks.createBlock( 'core/video', { src: file.url } );
			case 'audio':
				return wp.blocks.createBlock( 'core/audio', { src: file.url } );
			case 'pdf':
				return wp.blocks.createBlock( 'core/file', {
					href: file.url,
					fileName: file.filename,
					textLinkHref: file.url,
				} );
			default: {
				var link = el( 'a', null, file.title || file.filename );
				link.href = file.url;
				return wp.blocks.createBlock( 'core/paragraph', {
					content: link.outerHTML,
				} );
			}
		}
	}

	/**
	 * Open the media browser straight on the Internet Archive tab
	 * (Gutenberg sidebar entry point). Selecting a file inserts the
	 * matching hotlink block into the editor.
	 */
	function openIaBrowser() {
		var frame = wp.media( {
			title: __( 'Internet Archive', 'stanpress' ),
			multiple: false,
			library: {},
		} );
		frame.on( 'select', function () {
			var model = frame.state().get( 'selection' ).first();
			if ( ! model || ! wp.data ) {
				return;
			}
			var ia = model.get( 'stanpressIa' ) || {};
			var file = {
				identifier: ia.identifier || '',
				filename: ia.filename || model.get( 'filename' ) || '',
				kind: ia.kind || model.get( 'type' ) || 'file',
				url: model.get( 'url' ),
				alt: model.get( 'alt' ) || '',
				title: model.get( 'title' ) || '',
			};
			var block = blockForFile( file );
			if ( block ) {
				wp.data.dispatch( 'core/block-editor' ).insertBlocks( block );
			}
		} );
		frame.open();
		frame.content.mode( CONTENT_MODE );
		return frame;
	}

	/**
	 * Open the IA tab in featured-image mode (StanPress sidebar):
	 * choosing an image saves it as the current post's remote
	 * featured-image hotlink instead of inserting a block.
	 */
	function openIaFeaturedImage() {
		var frame = wp.media( {
			title: __( 'Featured image — Internet Archive', 'stanpress' ),
			multiple: false,
			library: { type: 'image' },
			stanpressMode: 'featured-image',
		} );
		frame.open();
		frame.content.mode( CONTENT_MODE );
		return frame;
	}

	window.StanPressIaMedia = {
		open: openIaBrowser,
		openFeaturedImage: openIaFeaturedImage,
		clearRemoteFeaturedImage: clearRemoteFeaturedImage,
		currentPostId: currentPostId,
		contentMode: CONTENT_MODE,
		bridgeRequest: bridgeRequest,
	};
} )();
