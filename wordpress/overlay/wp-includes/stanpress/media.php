<?php
/**
 * StanPress Beyond — media library integration (WordPress core overlay).
 *
 * Two media flows, both native to core:
 *
 * 1. Uploads inside Gutenberg/wp-admin. PHP running in WordPress
 *    Playground cannot call the Tauri host directly, so every upload is
 *    recorded in a small "outbox" option. The host polls
 *    GET stanpress/v1/media/outbox, uploads the file to the Internet
 *    Archive (or commits it to the GitHub repo), then acknowledges with
 *    POST stanpress/v1/media/outbox/ack. The attachment keeps working
 *    locally the whole time; the outbox is only the hand-off queue.
 *
 * 2. Remote media (Internet Archive hotlinks). Pure hotlink everywhere
 *    (Stanley, 2026-12-19): NO WordPress attachment is registered for IA
 *    media in any flow — single image/video/audio, gallery, or featured
 *    image. POST stanpress/v1/media/insert returns ready-to-insert
 *    hotlink block markup with attachment_id 0 and creates nothing.
 *    A remote featured image is post meta (_stanpress_thumbnail_url /
 *    _stanpress_thumbnail_alt) rendered by the thumbnail filters below;
 *    gallery inserts are core/gallery + inner core/image blocks with
 *    url+alt and no id. Legacy remote-reference attachments (created by
 *    the pre-2026-12-19 featured/gallery exception) are migrated
 *    idempotently: one referenced as a post's _thumbnail_id becomes
 *    that post's remote thumbnail meta and is detached; unreferenced
 *    ones are left untouched (never deleted silently) and counted in
 *    the stanpress_remote_attachment_migration option.
 *
 * Core code, not a plugin: wp-includes/stanpress/, loaded by a core
 * patch. See wordpress/README.md.
 *
 * Copyright (C) 2026 Stanley Garland
 *
 * This program is free software; you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation; either version 2 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * @package StanPress
 * @subpackage Core
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Media upload hand-off and remote (hotlinked) media.
 */
class StanPress_Media {

	const OUTBOX_OPTION = 'stanpress_media_outbox';

	/** Remote featured-image (hotlink) post meta keys. */
	const THUMBNAIL_URL_META = '_stanpress_thumbnail_url';
	const THUMBNAIL_ALT_META = '_stanpress_thumbnail_alt';

	/** Legacy remote-reference attachment meta (pre-pure-hotlink). */
	const REMOTE_URL_META = '_stanpress_remote_url';

	/** Migration report option (counts only; nothing is deleted). */
	const MIGRATION_OPTION = 'stanpress_remote_attachment_migration';

	/** Per-request guard so the legacy migration runs at most once. */
	private static $migration_ran = false;

	/**
	 * Register media hooks. Called from StanPress::bootstrap().
	 */
	public static function register_hooks() {
		add_filter( 'wp_handle_upload', array( __CLASS__, 'record_upload' ) );
		add_action( 'add_attachment', array( __CLASS__, 'record_attachment' ) );
		add_filter( 'wp_get_attachment_url', array( __CLASS__, 'remote_attachment_url' ), 10, 2 );
		add_filter( 'upload_mimes', array( __CLASS__, 'upload_mimes' ) );

		// Remote featured image (hotlink URL in post meta, no attachment).
		// Core filter names verified against WP 7.2
		// wp-includes/post-thumbnail-template.php: has_post_thumbnail,
		// post_thumbnail_html (the_post_thumbnail() renders through it),
		// post_thumbnail_url. get_the_post_thumbnail_url() early-returns
		// false with no _thumbnail_id before its filter can run, so a
		// small core patch (wordpress/patches/0003-remote-thumbnail-url)
		// consults remote_thumbnail_url() there.
		add_filter( 'has_post_thumbnail', array( __CLASS__, 'filter_has_post_thumbnail' ), 10, 3 );
		add_filter( 'post_thumbnail_html', array( __CLASS__, 'filter_post_thumbnail_html' ), 10, 5 );
		add_filter( 'post_thumbnail_url', array( __CLASS__, 'filter_post_thumbnail_url' ), 10, 3 );
		add_filter( 'admin_post_thumbnail_html', array( __CLASS__, 'filter_admin_post_thumbnail_html' ), 10, 3 );
		// Local and remote featured images are mutually exclusive:
		// setting a local _thumbnail_id clears the remote hotlink.
		add_action( 'added_post_meta', array( __CLASS__, 'clear_remote_on_local_thumbnail' ), 10, 4 );
		add_action( 'updated_post_meta', array( __CLASS__, 'clear_remote_on_local_thumbnail' ), 10, 4 );
		add_action( 'rest_api_init', array( __CLASS__, 'register_rest_fields' ) );
		// Legacy remote-reference attachment migration (idempotent).
		add_action( 'init', array( __CLASS__, 'maybe_migrate_remote_attachments' ), 20 );
	}

	/**
	 * Allow SVG uploads for the user's own static-site assets.
	 *
	 * Core blocks SVG because unsanitized SVG is an XSS vector on public
	 * multi-user sites. StanPress is a single-user local app editing the
	 * owner's own site, and the exported SVG is served from their own
	 * repo/archive item — the same trust level as the Custom HTML they
	 * already author. Gated by the stanpress_allow_svg_uploads option
	 * (default on) so the host can turn it off.
	 *
	 * @param array $mimes Allowed mime types by extension.
	 * @return array
	 */
	public static function upload_mimes( $mimes ) {
		if ( get_option( 'stanpress_allow_svg_uploads', true ) ) {
			$mimes['svg']  = 'image/svg+xml';
			$mimes['svgz'] = 'image/svg+xml';
		}
		return $mimes;
	}

	/**
	 * wp_handle_upload filter: queue the uploaded file for the host.
	 *
	 * @param array $upload {file, url, type} from wp_handle_upload().
	 * @return array Unmodified upload array.
	 */
	public static function record_upload( $upload ) {
		if ( ! empty( $upload['file'] ) && empty( $upload['error'] ) ) {
			self::enqueue_outbox(
				array(
					'kind'      => 'upload',
					'file'      => $upload['file'],
					'url'       => isset( $upload['url'] ) ? $upload['url'] : '',
					'mime_type' => isset( $upload['type'] ) ? $upload['type'] : '',
				)
			);
		}
		return $upload;
	}

	/**
	 * add_attachment action: attach the attachment ID to the newest
	 * matching outbox entry so the host can report back per-attachment.
	 *
	 * @param int $attachment_id New attachment post ID.
	 */
	public static function record_attachment( $attachment_id ) {
		$file = get_attached_file( $attachment_id );
		if ( ! $file ) {
			return; // Remote/hotlinked attachment: nothing to hand off.
		}
		$outbox = self::get_outbox();
		for ( $i = count( $outbox ) - 1; $i >= 0; $i-- ) {
			if ( $outbox[ $i ]['file'] === $file && empty( $outbox[ $i ]['attachment_id'] ) ) {
				$outbox[ $i ]['attachment_id'] = (int) $attachment_id;
				update_option( self::OUTBOX_OPTION, $outbox, false );
				return;
			}
		}
		self::enqueue_outbox(
			array(
				'kind'          => 'upload',
				'file'          => $file,
				'url'           => (string) wp_get_attachment_url( $attachment_id ),
				'mime_type'     => (string) get_post_mime_type( $attachment_id ),
				'attachment_id' => (int) $attachment_id,
			)
		);
	}

	/**
	 * Append one entry to the host hand-off queue.
	 *
	 * @param array $entry Entry fields; id and queued_at are added here.
	 * @return array The stored entry.
	 */
	public static function enqueue_outbox( $entry ) {
		$outbox  = self::get_outbox();
		$entry   = array_merge(
			array(
				'id'            => wp_generate_uuid4(),
				'attachment_id' => 0,
				'queued_at'     => gmdate( 'c' ),
			),
			$entry
		);
		$outbox[] = $entry;
		update_option( self::OUTBOX_OPTION, $outbox, false );
		/**
		 * Fires when media is queued for the StanPress host app.
		 *
		 * @param array $entry Outbox entry.
		 */
		do_action( 'stanpress_media_queued', $entry );
		return $entry;
	}

	/**
	 * @return array<int,array> Pending outbox entries.
	 */
	public static function get_outbox() {
		$outbox = get_option( self::OUTBOX_OPTION, array() );
		return is_array( $outbox ) ? array_values( $outbox ) : array();
	}

	/**
	 * Remove acknowledged entries (host has uploaded/committed them).
	 *
	 * @param array $ids Outbox entry IDs to remove.
	 * @return int Number of entries remaining.
	 */
	public static function ack_outbox( $ids ) {
		$ids    = array_map( 'strval', (array) $ids );
		$outbox = array_values(
			array_filter(
				self::get_outbox(),
				static function ( $entry ) use ( $ids ) {
					return ! in_array( (string) $entry['id'], $ids, true );
				}
			)
		);
		update_option( self::OUTBOX_OPTION, $outbox, false );
		return count( $outbox );
	}

	/**
	 * Pure-hotlink insert descriptor for a remote file (e.g. an
	 * Internet Archive item file). Creates NOTHING in WordPress: no
	 * attachment, no post meta — the returned block markup hotlinks the
	 * remote URL directly (Stanley, 2026-12-19).
	 *
	 * Back-compat shape: the response keeps the old keys, but
	 * attachment_id is now always 0 (there is no attachment) and the
	 * block carries no id attribute / wp-image-N class. Callers must
	 * not treat attachment_id as a media-library reference.
	 *
	 * @param array $args {
	 *     @type string $url           Remote file URL. Required, http(s).
	 *     @type string $title         Display title.
	 *     @type string $alt           Alt text.
	 *     @type string $caption       Caption.
	 *     @type string $source        Origin tag, e.g. "internet-archive".
	 *     @type string $ia_identifier Internet Archive item identifier.
	 * }
	 * @return array{attachment_id:int,url:string,alt:string,title:string,hotlink:bool,block:string}|WP_Error
	 */
	public static function insert_remote( $args ) {
		$url = isset( $args['url'] ) ? esc_url_raw( $args['url'] ) : '';
		if ( '' === $url || ! preg_match( '#^https?://#i', $url ) ) {
			return new WP_Error( 'stanpress_media_url', 'A valid http(s) url is required.', array( 'status' => 400 ) );
		}

		$filename = basename( (string) wp_parse_url( $url, PHP_URL_PATH ) );
		$title    = ! empty( $args['title'] ) ? sanitize_text_field( $args['title'] ) : $filename;
		$alt      = isset( $args['alt'] ) ? sanitize_text_field( $args['alt'] ) : '';
		$caption  = isset( $args['caption'] ) ? sanitize_text_field( $args['caption'] ) : '';

		return array(
			'attachment_id' => 0,
			'url'           => $url,
			'alt'           => $alt,
			'title'         => $title,
			'hotlink'       => true,
			'source'        => isset( $args['source'] ) ? sanitize_key( $args['source'] ) : '',
			'ia_identifier' => isset( $args['ia_identifier'] ) ? sanitize_text_field( $args['ia_identifier'] ) : '',
			'block'         => self::image_block_markup( $url, $alt, $caption ),
		);
	}

	/**
	 * Serialized core/image block for a hotlinked remote image.
	 * No id attribute and no wp-image-N class: there is no attachment.
	 *
	 * @param string $url     Image URL.
	 * @param string $alt     Alt text.
	 * @param string $caption Caption (may be empty).
	 * @return string Block markup.
	 */
	public static function image_block_markup( $url, $alt, $caption ) {
		$attrs   = wp_json_encode(
			array(
				'sizeSlug'        => 'full',
				'linkDestination' => 'none',
			)
		);
		$figure  = '<figure class="wp-block-image size-full">';
		$figure .= '<img src="' . esc_url( $url ) . '" alt="' . esc_attr( $alt ) . '"/>';
		if ( '' !== $caption ) {
			$figure .= '<figcaption class="wp-element-caption">' . esc_html( $caption ) . '</figcaption>';
		}
		$figure .= '</figure>';
		return "<!-- wp:image {$attrs} -->\n{$figure}\n<!-- /wp:image -->";
	}

	/**
	 * wp_get_attachment_url filter: LEGACY remote-reference attachments
	 * (created before pure hotlinking) still resolve to their hotlink
	 * URL everywhere core asks, so old content keeps rendering. No new
	 * such attachments are created anywhere.
	 *
	 * @param string|false $url           Attachment URL.
	 * @param int          $attachment_id Attachment ID.
	 * @return string|false
	 */
	public static function remote_attachment_url( $url, $attachment_id ) {
		$remote = get_post_meta( $attachment_id, self::REMOTE_URL_META, true );
		return is_string( $remote ) && '' !== $remote ? $remote : $url;
	}

	/* ------------------------------------------------ remote featured image */

	/**
	 * Resolve a post argument (ID, WP_Post, or null for the global
	 * post) to a post ID, or 0.
	 *
	 * @param int|WP_Post|null $post Post reference.
	 * @return int
	 */
	private static function resolve_post_id( $post ) {
		$resolved = get_post( $post );
		return $resolved ? (int) $resolved->ID : 0;
	}

	/**
	 * Remote featured-image hotlink URL for a post, or '' when none.
	 * Public for the get_the_post_thumbnail_url() core patch.
	 *
	 * @param int|WP_Post|null $post Post reference.
	 * @return string
	 */
	public static function remote_thumbnail_url( $post ) {
		$post_id = self::resolve_post_id( $post );
		if ( ! $post_id ) {
			return '';
		}
		$url = get_post_meta( $post_id, self::THUMBNAIL_URL_META, true );
		return is_string( $url ) && preg_match( '#^https?://#i', $url ) ? $url : '';
	}

	/**
	 * Featured-image state for a post: remote hotlink and/or local
	 * attachment. The two are mutually exclusive in normal use
	 * (setting one clears the other); if both exist (manual meta),
	 * the remote hotlink wins for display/export.
	 *
	 * @param int $post_id Post ID.
	 * @return array{post_id:int,url:string,alt:string,remote_url:string,remote_alt:string,attachment_id:int,is_remote:bool,has_featured_image:bool}
	 */
	public static function featured_image_state( $post_id ) {
		$post_id       = (int) $post_id;
		$remote_url    = self::remote_thumbnail_url( $post_id );
		$remote_alt    = (string) get_post_meta( $post_id, self::THUMBNAIL_ALT_META, true );
		$attachment_id = (int) get_post_meta( $post_id, '_thumbnail_id', true );
		$local_url     = $attachment_id ? (string) wp_get_attachment_url( $attachment_id ) : '';
		$local_alt     = $attachment_id
			? (string) get_post_meta( $attachment_id, '_wp_attachment_image_alt', true )
			: '';
		return array(
			'post_id'            => $post_id,
			'url'                => '' !== $remote_url ? $remote_url : $local_url,
			'alt'                => '' !== $remote_url ? $remote_alt : $local_alt,
			'remote_url'         => $remote_url,
			'remote_alt'         => $remote_alt,
			'attachment_id'      => $attachment_id,
			'is_remote'          => '' !== $remote_url,
			'has_featured_image' => '' !== $remote_url || $attachment_id > 0,
		);
	}

	/**
	 * Set the remote featured-image hotlink for a post. No attachment
	 * is created; any local featured image is detached (the local
	 * media file itself is untouched in the library).
	 *
	 * @param int    $post_id Post ID.
	 * @param string $url     Remote image URL, http(s).
	 * @param string $alt     Alt text.
	 * @return array|WP_Error Featured-image state.
	 */
	public static function set_remote_thumbnail( $post_id, $url, $alt = '' ) {
		$post_id = (int) $post_id;
		if ( ! get_post( $post_id ) ) {
			return new WP_Error( 'stanpress_post_not_found', 'Post not found.', array( 'status' => 404 ) );
		}
		$url = esc_url_raw( (string) $url );
		if ( '' === $url || ! preg_match( '#^https?://#i', $url ) ) {
			return new WP_Error( 'stanpress_thumbnail_url', 'A valid http(s) url is required.', array( 'status' => 400 ) );
		}
		update_post_meta( $post_id, self::THUMBNAIL_URL_META, $url );
		update_post_meta( $post_id, self::THUMBNAIL_ALT_META, sanitize_text_field( (string) $alt ) );
		delete_post_meta( $post_id, '_thumbnail_id' );
		return self::featured_image_state( $post_id );
	}

	/**
	 * Clear the remote featured-image hotlink (local featured image,
	 * if any, is left alone).
	 *
	 * @param int $post_id Post ID.
	 * @return array|WP_Error Featured-image state.
	 */
	public static function clear_remote_thumbnail( $post_id ) {
		$post_id = (int) $post_id;
		if ( ! get_post( $post_id ) ) {
			return new WP_Error( 'stanpress_post_not_found', 'Post not found.', array( 'status' => 404 ) );
		}
		delete_post_meta( $post_id, self::THUMBNAIL_URL_META );
		delete_post_meta( $post_id, self::THUMBNAIL_ALT_META );
		return self::featured_image_state( $post_id );
	}

	/**
	 * added/updated_post_meta: a local featured image being set
	 * clears the remote hotlink (mutual exclusion). Deleting
	 * _thumbnail_id does not fire this, so set_remote_thumbnail()
	 * detaching the local image never clears what it just set.
	 *
	 * @param int    $meta_id    Meta row ID (unused).
	 * @param int    $object_id  Post ID.
	 * @param string $meta_key   Meta key.
	 * @param mixed  $meta_value Meta value.
	 */
	public static function clear_remote_on_local_thumbnail( $meta_id, $object_id, $meta_key, $meta_value ) { // phpcs:ignore Generic.CodeAnalysis.UnusedFunctionParameter -- hook signature.
		if ( '_thumbnail_id' !== $meta_key || (int) $meta_value <= 0 ) {
			return;
		}
		if ( '' !== (string) get_post_meta( $object_id, self::THUMBNAIL_URL_META, true ) ) {
			delete_post_meta( $object_id, self::THUMBNAIL_URL_META );
			delete_post_meta( $object_id, self::THUMBNAIL_ALT_META );
		}
	}

	/**
	 * has_post_thumbnail filter: a remote hotlink counts.
	 *
	 * @param bool             $has_thumbnail Core result.
	 * @param int|WP_Post|null $post          Post reference.
	 * @param int|false        $thumbnail_id  Local thumbnail ID (unused).
	 * @return bool
	 */
	public static function filter_has_post_thumbnail( $has_thumbnail, $post, $thumbnail_id ) { // phpcs:ignore Generic.CodeAnalysis.UnusedFunctionParameter -- filter signature.
		return $has_thumbnail || '' !== self::remote_thumbnail_url( $post );
	}

	/**
	 * post_thumbnail_url filter: remote hotlink wins when set. (When
	 * only the remote image exists, core's get_the_post_thumbnail_url
	 * reaches this via the 0003 core patch.)
	 *
	 * @param string|false     $thumbnail_url Core URL.
	 * @param int|WP_Post|null $post          Post reference.
	 * @param string|int[]     $size          Requested size (unused: hotlink is full-size).
	 * @return string|false
	 */
	public static function filter_post_thumbnail_url( $thumbnail_url, $post, $size ) { // phpcs:ignore Generic.CodeAnalysis.UnusedFunctionParameter -- filter signature.
		$remote = self::remote_thumbnail_url( $post );
		return '' !== $remote ? $remote : $thumbnail_url;
	}

	/**
	 * post_thumbnail_html filter (the_post_thumbnail() renders through
	 * this): build the img tag for the remote hotlink. No wp-image-N
	 * class — there is no attachment.
	 *
	 * @param string       $html         Core HTML (empty when no local thumbnail).
	 * @param int          $post_id      Post ID.
	 * @param int          $thumbnail_id Local thumbnail ID (unused).
	 * @param string|int[] $size         Requested size.
	 * @param string|array $attr         Image attributes.
	 * @return string
	 */
	public static function filter_post_thumbnail_html( $html, $post_id, $thumbnail_id, $size, $attr ) { // phpcs:ignore Generic.CodeAnalysis.UnusedFunctionParameter -- filter signature.
		$state = self::featured_image_state( $post_id );
		if ( ! $state['is_remote'] ) {
			return $html;
		}
		$attr = wp_parse_args( $attr );
		$size_slug = is_string( $size ) && '' !== $size ? $size : 'full';
		$class = 'attachment-' . $size_slug . ' size-' . $size_slug
			. ' wp-post-image stanpress-remote-thumbnail';
		if ( ! empty( $attr['class'] ) ) {
			$class .= ' ' . $attr['class'];
		}
		$alt = isset( $attr['alt'] ) ? (string) $attr['alt'] : $state['remote_alt'];
		$img = '<img src="' . esc_url( $state['remote_url'] ) . '"'
			. ' class="' . esc_attr( $class ) . '"'
			. ' alt="' . esc_attr( $alt ) . '"'
			. ' decoding="async"';
		if ( ! empty( $attr['loading'] ) ) {
			$img .= ' loading="' . esc_attr( $attr['loading'] ) . '"';
		}
		return $img . ' />';
	}

	/**
	 * admin_post_thumbnail_html filter (classic post.php featured-image
	 * metabox): show the remote hotlink with replace/remove controls.
	 * The remove link is wired by ia-media-browser.js
	 * (.stanpress-remove-remote-thumbnail -> DELETE stanpress/v1/featured-image).
	 *
	 * @param string $content      Core metabox HTML.
	 * @param int    $post_id      Post ID.
	 * @param int    $thumbnail_id Local thumbnail ID.
	 * @return string
	 */
	public static function filter_admin_post_thumbnail_html( $content, $post_id, $thumbnail_id ) {
		if ( $thumbnail_id ) {
			return $content;
		}
		$state = self::featured_image_state( $post_id );
		if ( ! $state['is_remote'] ) {
			return $content;
		}
		return '<p class="hide-if-no-js">'
			. '<a href="#" id="set-post-thumbnail" aria-describedby="set-post-thumbnail-desc">'
			. '<img src="' . esc_url( $state['remote_url'] ) . '" alt="'
			. esc_attr( $state['remote_alt'] ) . '" style="max-width:100%;height:auto;" />'
			. '</a></p>'
			. '<p class="hide-if-no-js howto" id="set-post-thumbnail-desc">'
			. esc_html__( 'Remote featured image (hotlinked, no media-library attachment). Click the image to replace it with a local one.', 'stanpress' )
			. '</p>'
			. '<p class="hide-if-no-js"><a href="#" class="stanpress-remove-remote-thumbnail" data-post-id="'
			. (int) $post_id . '">'
			. esc_html__( 'Remove remote featured image', 'stanpress' )
			. '</a></p>';
	}

	/**
	 * REST: stanpress_featured_image_url on posts/pages, so clients
	 * see the effective featured image even though core featured_media
	 * is 0 for a remote hotlink (graceful: no fake attachment ID).
	 */
	public static function register_rest_fields() {
		foreach ( array( 'post', 'page' ) as $post_type ) {
			register_rest_field(
				$post_type,
				'stanpress_featured_image_url',
				array(
					'get_callback' => static function ( $post_arr ) {
						$state = StanPress_Media::featured_image_state( (int) $post_arr['id'] );
						return $state['url'];
					},
					'schema'       => array(
						'type'        => 'string',
						'description' => 'Effective featured image URL (remote hotlink or local attachment).',
						'context'     => array( 'view', 'edit' ),
					),
				)
			);
		}
	}

	/* ------------------------------------------------ legacy migration */

	/**
	 * Migrate legacy remote-reference attachments (created by the old
	 * featured/gallery exception) to pure hotlinks. Idempotent, runs
	 * on init (one indexed meta query; this is a single-user local
	 * instance):
	 *
	 * - A legacy attachment referenced as a post's _thumbnail_id
	 *   becomes that post's _stanpress_thumbnail_url/_alt and the
	 *   _thumbnail_id reference is detached.
	 * - Legacy attachments not referenced as a thumbnail (e.g. only
	 *   in old gallery/image block markup, where the remote URL
	 *   filter keeps them rendering) are left completely untouched.
	 * - Nothing is ever deleted. Counts are reported in the
	 *   stanpress_remote_attachment_migration option (surfaced in
	 *   GET stanpress/v1/health).
	 */
	public static function maybe_migrate_remote_attachments() {
		if ( self::$migration_ran ) {
			return;
		}
		self::$migration_ran = true;

		// Direct postmeta lookups, not WP_Query: this runs on init,
		// before REST cookie auth is determined, and WP_Query would
		// hide draft/private posts from a not-yet-authenticated
		// request — exactly the posts whose featured image must
		// migrate. Single-user local instance; indexed meta keys.
		global $wpdb;
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery -- see above.
		$remote_ids = $wpdb->get_col(
			$wpdb->prepare(
				"SELECT pm.post_id FROM {$wpdb->postmeta} pm
				INNER JOIN {$wpdb->posts} p ON p.ID = pm.post_id
				WHERE pm.meta_key = %s AND p.post_type = 'attachment'
				AND p.post_status NOT IN ('trash', 'auto-draft')",
				self::REMOTE_URL_META
			)
		);
		if ( empty( $remote_ids ) ) {
			return;
		}
		$remote_ids = array_map( 'intval', $remote_ids );

		// All _thumbnail_id rows, filtered in PHP: no JOIN/IN/CAST for
		// Playground's MySQL->SQLite translator to mishandle, and no
		// WP_Query permission filtering. Thumbnail rows are few in a
		// single-user local instance.
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery -- see above.
		$thumbnail_rows = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT post_id, meta_value FROM {$wpdb->postmeta} WHERE meta_key = %s",
				'_thumbnail_id'
			)
		);
		$migration_error = (string) $wpdb->last_error;
		$referencing     = array();
		foreach ( is_array( $thumbnail_rows ) ? $thumbnail_rows : array() as $row ) {
			if ( ! in_array( (int) $row->meta_value, $remote_ids, true ) ) {
				continue;
			}
			$status = get_post_status( (int) $row->post_id );
			$type   = get_post_type( (int) $row->post_id );
			// auto-draft included: the editor's current page may not
			// have been saved yet, and converting it is harmless.
			if ( ! $status || 'trash' === $status
				|| in_array( $type, array( 'revision', 'attachment' ), true ) ) {
				continue;
			}
			$referencing[] = (int) $row->post_id;
		}

		$converted = array();
		foreach ( $referencing as $post_id ) {
			$attachment_id = (int) get_post_meta( $post_id, '_thumbnail_id', true );
			$remote_url    = (string) get_post_meta( $attachment_id, self::REMOTE_URL_META, true );
			if ( ! $attachment_id || ! preg_match( '#^https?://#i', $remote_url ) ) {
				continue;
			}
			$alt = (string) get_post_meta( $attachment_id, '_wp_attachment_image_alt', true );
			update_post_meta( $post_id, self::THUMBNAIL_URL_META, esc_url_raw( $remote_url ) );
			update_post_meta( $post_id, self::THUMBNAIL_ALT_META, $alt );
			delete_post_meta( $post_id, '_thumbnail_id' );
			$converted[] = array(
				'post_id'       => (int) $post_id,
				'attachment_id' => $attachment_id,
				'url'           => $remote_url,
			);
		}

		$previous = get_option( self::MIGRATION_OPTION, array() );
		$previous = is_array( $previous ) ? $previous : array();
		if ( empty( $converted ) && empty( $referencing )
			&& isset( $previous['remaining_remote_attachments'] )
			&& (int) $previous['remaining_remote_attachments'] === count( $remote_ids ) ) {
			return; // Nothing changed: do not write the option every request.
		}
		update_option(
			self::MIGRATION_OPTION,
			array(
				'converted_total'           => ( isset( $previous['converted_total'] ) ? (int) $previous['converted_total'] : 0 ) + count( $converted ),
				'last_converted'            => $converted,
				'remaining_remote_attachments' => count( $remote_ids ),
				'referencing_posts'            => count( $referencing ),
				'remote_ids'                   => $remote_ids,
				'last_error'                   => $migration_error,
				'last_run'                  => gmdate( 'c' ),
			),
			false
		);
	}
}
