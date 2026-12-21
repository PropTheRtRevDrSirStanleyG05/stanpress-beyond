<?php
/**
 * StanPress Beyond — static import helper (WordPress core overlay).
 *
 * Wraps raw static-site HTML in Gutenberg Custom HTML blocks so an
 * existing hand-written page can be edited in Gutenberg without losing
 * markup, and splits a full HTML document into body / head CSS / head JS
 * so the document shell round-trips through the injection store instead
 * of being flattened into the page body.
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
 * Imports raw HTML as block content.
 */
class StanPress_Import {

	/**
	 * Does this content already contain serialized blocks?
	 *
	 * @param string $content Candidate content.
	 * @return bool
	 */
	public static function has_block_markup( $content ) {
		return false !== strpos( (string) $content, '<!-- wp:' );
	}

	/**
	 * Wrap raw HTML in a single Custom HTML (core/html) block.
	 *
	 * Already-serialized block content is returned unchanged, so importing
	 * a page that StanPress previously exported is a no-op rather than a
	 * block nested inside a block.
	 *
	 * @param string $html Raw HTML fragment (or serialized blocks).
	 * @return string Serialized block content.
	 */
	public static function wrap_html( $html ) {
		$html = trim( (string) $html );
		if ( '' === $html ) {
			return '';
		}
		if ( self::has_block_markup( $html ) ) {
			return $html;
		}
		// A literal closing block delimiter inside the source would end the
		// block early when re-parsed; neutralize that one sequence. It can
		// only occur in hand-written comments, never in rendered markup.
		$html = str_replace( '<!-- /wp:html -->', '<!-- /wp:html (escaped by StanPress import) -->', $html );
		return "<!-- wp:html -->\n" . $html . "\n<!-- /wp:html -->";
	}

	/**
	 * Split a full HTML document into the parts StanPress stores separately.
	 *
	 * Fragments (no <body>) pass through as the body with empty head parts.
	 * Inline <style>/<script> from <head> are returned separately so the
	 * caller can put them in the injection store; external stylesheet /
	 * script tags stay listed in 'head_assets' for the host to re-emit.
	 *
	 * This is a deliberately small, predictable splitter for the user's own
	 * static pages, not a general HTML parser: it does not rewrite the body.
	 *
	 * @param string $html Full document or fragment.
	 * @return array{title:string,body:string,css:string,js_head:string,head_assets:array<int,string>}
	 */
	public static function extract_document( $html ) {
		$html   = (string) $html;
		$result = array(
			'title'       => '',
			'body'        => trim( $html ),
			'css'         => '',
			'js_head'     => '',
			'head_assets' => array(),
		);

		if ( preg_match( '#<title[^>]*>(.*?)</title>#is', $html, $m ) ) {
			$result['title'] = trim( html_entity_decode( wp_strip_all_tags( $m[1] ), ENT_QUOTES, 'UTF-8' ) );
		}

		$head = '';
		if ( preg_match( '#<head[^>]*>(.*?)</head>#is', $html, $m ) ) {
			$head = $m[1];
		}
		if ( '' !== $head ) {
			if ( preg_match_all( '#<style[^>]*>(.*?)</style>#is', $head, $styles ) ) {
				$result['css'] = trim( implode( "\n", $styles[1] ) );
			}
			if ( preg_match_all( '#<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>#is', $head, $scripts ) ) {
				$result['js_head'] = trim( implode( "\n", $scripts[1] ) );
			}
			if ( preg_match_all( '#<(?:link|script)\b[^>]*(?:href|src)="([^"]+)"[^>]*>#i', $head, $assets ) ) {
				$result['head_assets'] = array_values( array_unique( $assets[1] ) );
			}
		}

		if ( preg_match( '#<body[^>]*>(.*)</body>#is', $html, $m ) ) {
			$result['body'] = trim( $m[1] );
		}

		if ( '' === $result['title'] && preg_match( '#<h1[^>]*>(.*?)</h1>#is', $result['body'], $m ) ) {
			$result['title'] = trim( html_entity_decode( wp_strip_all_tags( $m[1] ), ENT_QUOTES, 'UTF-8' ) );
		}

		return $result;
	}

	/**
	 * Create or update the page that mirrors one static-site file.
	 *
	 * Pages are matched by their _stanpress_path meta, so re-importing the
	 * same repo file updates the same page instead of duplicating it.
	 *
	 * @param array $args {
	 *     @type string $path   Repo-relative path, e.g. "about.html". Required.
	 *     @type string $html   Raw HTML (full document or fragment). Required.
	 *     @type string $title  Page title; derived from the document if empty.
	 *     @type string $status Post status. Default 'publish'.
		 *     @type string $sha    Source blob SHA from GitHub, stored for sync.
		 * }
		 * @return array{post_id:int,created:bool,path:string,title:string,css:string,js_head:string,head_assets:array}|WP_Error
		 */
		public static function import_page( $args ) {
			$path = isset( $args['path'] ) ? trim( (string) $args['path'] ) : '';
			$html = isset( $args['html'] ) ? (string) $args['html'] : '';
			if ( '' === $path || '' === trim( $html ) ) {
				return new WP_Error( 'stanpress_import_args', 'path and html are required.', array( 'status' => 400 ) );
			}
			if ( ! StanPress_Export::is_safe_site_path( $path ) ) {
				return new WP_Error( 'stanpress_unsafe_path', 'The static-site path must be relative and cannot contain traversal segments.', array( 'status' => 400 ) );
			}

			$doc     = self::extract_document( $html );
			$title   = ! empty( $args['title'] ) ? (string) $args['title'] : $doc['title'];
		if ( '' === $title ) {
			$title = ucwords( str_replace( array( '-', '_' ), ' ', basename( $path, '.html' ) ) );
		}
		$content = self::wrap_html( $doc['body'] );
		$status  = ! empty( $args['status'] ) ? sanitize_key( $args['status'] ) : 'publish';

		$existing = get_posts(
			array(
				'post_type'      => 'page',
				'post_status'    => 'any',
				'posts_per_page' => 1,
				'meta_key'       => '_stanpress_path', // phpcs:ignore WordPress.DB.SlowDBQuery -- single-user local app, tiny page count.
				'meta_value'     => $path, // phpcs:ignore WordPress.DB.SlowDBQuery
			)
		);

		$postarr = array(
			'post_type'    => 'page',
			'post_title'   => $title,
			'post_content' => $content,
			'post_status'  => $status,
		);
		$created = empty( $existing );
		if ( ! $created ) {
			$postarr['ID'] = $existing[0]->ID;
		} else {
			$slug = basename( $path, '.html' );
			$postarr['post_name'] = 'index' === $slug ? 'home' : sanitize_title( $slug );
		}

		// wp_slash: post_content must reach the DB byte-identical so the
		// Custom HTML round-trips; wp_insert_post unslashes its input.
		$post_id = wp_insert_post( wp_slash( $postarr ), true );
		if ( is_wp_error( $post_id ) ) {
			return $post_id;
		}

		update_post_meta( $post_id, '_stanpress_path', $path );
		if ( ! empty( $args['sha'] ) ) {
			update_post_meta( $post_id, '_stanpress_source_sha', sanitize_text_field( $args['sha'] ) );
		}

		return array(
			'post_id'     => (int) $post_id,
			'created'     => $created,
			'path'        => $path,
			'title'       => $title,
			'css'         => $doc['css'],
			'js_head'     => $doc['js_head'],
			'head_assets' => $doc['head_assets'],
		);
	}
}
