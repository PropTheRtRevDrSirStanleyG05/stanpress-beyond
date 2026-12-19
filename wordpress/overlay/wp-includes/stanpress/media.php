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
 * 2. Remote media (Internet Archive hotlinks). POST stanpress/v1/media/insert
 *    registers an attachment that points at the remote URL, so it shows in
 *    the media library and inserts as a normal core/image block whose
 *    exported HTML hotlinks the archive.org file.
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
 * Media upload hand-off and remote (hotlinked) attachments.
 */
class StanPress_Media {

	const OUTBOX_OPTION = 'stanpress_media_outbox';

	/**
	 * Register media hooks. Called from StanPress::bootstrap().
	 */
	public static function register_hooks() {
		add_filter( 'wp_handle_upload', array( __CLASS__, 'record_upload' ) );
		add_action( 'add_attachment', array( __CLASS__, 'record_attachment' ) );
		add_filter( 'wp_get_attachment_url', array( __CLASS__, 'remote_attachment_url' ), 10, 2 );
		add_filter( 'upload_mimes', array( __CLASS__, 'upload_mimes' ) );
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
	 * Register a remote file (e.g. an Internet Archive item file) as a
	 * media-library attachment and return ready-to-insert block markup.
	 *
	 * @param array $args {
	 *     @type string $url           Remote file URL. Required, http(s).
	 *     @type string $title         Attachment title.
	 *     @type string $alt           Alt text.
	 *     @type string $caption       Caption.
	 *     @type string $source        Origin tag, e.g. "internet-archive".
	 *     @type string $ia_identifier Internet Archive item identifier.
	 * }
	 * @return array{attachment_id:int,url:string,block:string}|WP_Error
	 */
	public static function insert_remote( $args ) {
		$url = isset( $args['url'] ) ? esc_url_raw( $args['url'] ) : '';
		if ( '' === $url || ! preg_match( '#^https?://#i', $url ) ) {
			return new WP_Error( 'stanpress_media_url', 'A valid http(s) url is required.', array( 'status' => 400 ) );
		}

		$filename  = basename( (string) wp_parse_url( $url, PHP_URL_PATH ) );
		$filetype  = wp_check_filetype( $filename );
		$mime_type = ! empty( $filetype['type'] ) ? $filetype['type'] : 'application/octet-stream';
		$title     = ! empty( $args['title'] ) ? sanitize_text_field( $args['title'] ) : $filename;
		$alt       = isset( $args['alt'] ) ? sanitize_text_field( $args['alt'] ) : '';
		$caption   = isset( $args['caption'] ) ? sanitize_text_field( $args['caption'] ) : '';

		$attachment_id = wp_insert_attachment(
			array(
				'post_title'     => $title,
				'post_excerpt'   => $caption,
				'post_status'    => 'inherit',
				'post_mime_type' => $mime_type,
				'guid'           => $url,
			),
			false // No local file: this attachment is a remote reference.
		);
		if ( is_wp_error( $attachment_id ) || ! $attachment_id ) {
			return new WP_Error( 'stanpress_media_insert', 'Could not register the remote attachment.', array( 'status' => 500 ) );
		}

		update_post_meta( $attachment_id, '_stanpress_remote_url', $url );
		update_post_meta( $attachment_id, '_wp_attachment_image_alt', $alt );
		if ( ! empty( $args['source'] ) ) {
			update_post_meta( $attachment_id, '_stanpress_media_source', sanitize_key( $args['source'] ) );
		}
		if ( ! empty( $args['ia_identifier'] ) ) {
			update_post_meta( $attachment_id, '_stanpress_ia_identifier', sanitize_text_field( $args['ia_identifier'] ) );
		}

		return array(
			'attachment_id' => (int) $attachment_id,
			'url'           => $url,
			'block'         => self::image_block_markup( $attachment_id, $url, $alt, $caption ),
		);
	}

	/**
	 * Serialized core/image block for a remote attachment.
	 *
	 * @param int    $attachment_id Attachment ID.
	 * @param string $url           Image URL.
	 * @param string $alt           Alt text.
	 * @param string $caption       Caption (may be empty).
	 * @return string Block markup.
	 */
	public static function image_block_markup( $attachment_id, $url, $alt, $caption ) {
		$attrs   = wp_json_encode(
			array(
				'id'              => (int) $attachment_id,
				'sizeSlug'        => 'full',
				'linkDestination' => 'none',
			)
		);
		$figure  = '<figure class="wp-block-image size-full">';
		$figure .= '<img src="' . esc_url( $url ) . '" alt="' . esc_attr( $alt ) . '" class="wp-image-' . (int) $attachment_id . '"/>';
		if ( '' !== $caption ) {
			$figure .= '<figcaption class="wp-element-caption">' . esc_html( $caption ) . '</figcaption>';
		}
		$figure .= '</figure>';
		return "<!-- wp:image {$attrs} -->\n{$figure}\n<!-- /wp:image -->";
	}

	/**
	 * wp_get_attachment_url filter: remote attachments resolve to their
	 * hotlink URL everywhere core asks (library, editor, export).
	 *
	 * @param string|false $url           Attachment URL.
	 * @param int          $attachment_id Attachment ID.
	 * @return string|false
	 */
	public static function remote_attachment_url( $url, $attachment_id ) {
		$remote = get_post_meta( $attachment_id, '_stanpress_remote_url', true );
		return is_string( $remote ) && '' !== $remote ? $remote : $url;
	}
}
