<?php
/**
 * StanPress Beyond — static export helper (WordPress core overlay).
 *
 * Renders a page's Gutenberg blocks to clean static HTML for publishing
 * back to the user's static GitHub site. This is core code, not a plugin:
 * it lives in wp-includes/stanpress/ and is loaded by a core patch
 * (see wordpress/patches/). See wordpress/README.md.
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
 * Renders block content to clean static HTML.
 */
class StanPress_Export {

	/**
	 * Render serialized block content to an HTML fragment.
	 *
	 * Block delimiter comments never appear in the output: render_block()
	 * returns only the block's rendered HTML. Dynamic blocks render through
	 * their registered render callbacks, exactly as on the front end.
	 *
	 * @param string $content Serialized block content (post_content).
	 * @return string HTML fragment, trimmed.
	 */
	public static function render_blocks_to_html( $content ) {
		$blocks = parse_blocks( (string) $content );
		$html   = '';
		foreach ( $blocks as $block ) {
			$html .= render_block( $block );
		}
		return trim( $html );
	}

	/**
	 * Summarize the blocks in serialized content (for the host app / UI).
	 *
	 * @param string $content Serialized block content.
	 * @return array<int,array{name:string,inner_blocks:int}> Block summary.
	 */
	public static function summarize_blocks( $content ) {
		$summary = array();
		foreach ( parse_blocks( (string) $content ) as $block ) {
			if ( null === $block['blockName'] && '' === trim( (string) $block['innerHTML'] ) ) {
				continue; // Freeform whitespace between blocks.
			}
			$summary[] = array(
				'name'         => null === $block['blockName'] ? 'core/freeform' : $block['blockName'],
				'inner_blocks' => isset( $block['innerBlocks'] ) ? count( $block['innerBlocks'] ) : 0,
			);
		}
		return $summary;
	}

	/**
	 * Check that a stored static-site path is relative and traversal-free.
	 *
	 * @param mixed $path Candidate path from post meta or a REST request.
	 * @return bool
	 */
	public static function is_safe_site_path( $path ) {
		if ( ! is_string( $path ) || '' === trim( $path ) || preg_match( '/[\x00-\x1F\x7F]/', $path ) ) {
			return false;
		}
		$path = trim( $path );
		if ( '\\' === substr( $path, 0, 1 ) || '/' === substr( $path, 0, 1 ) || preg_match( '/^[a-zA-Z]:/', $path ) ) {
			return false;
		}
		foreach ( explode( '/', $path ) as $segment ) {
			if ( '' === $segment || '.' === $segment || '..' === $segment ) {
				return false;
			}
		}
		return false === strpos( $path, '\\' );
	}

	/**
	 * The static-site path a page should be published to.
	 *
	 * The host app stores the original repo path in the _stanpress_path
	 * post meta on import; that path always wins so a round-trip never
	 * renames a file. New pages fall back to "<slug>.html", and the
	 * front page to "index.html".
	 *
	 * @param WP_Post $post Page post object.
	 * @return string Repo-relative path, no leading slash.
	 */
	public static function path_for_page( $post ) {
		$stored = get_post_meta( $post->ID, '_stanpress_path', true );
		if ( self::is_safe_site_path( $stored ) ) {
			return trim( $stored );
		}
		$front_page_id = (int) get_option( 'page_on_front' );
		if ( $front_page_id > 0 && $front_page_id === (int) $post->ID ) {
			return 'index.html';
		}
		$slug = '' !== $post->post_name ? $post->post_name : sanitize_title( $post->post_title );
		return $slug . '.html';
	}

	/**
	 * Export one page.
	 *
	 * @param WP_Post $post    Page post object.
	 * @param array   $options {
	 *     @type bool $document Wrap the fragment in a full HTML document
	 *                          (doctype, head, stored CSS/JS injection).
	 * }
	 * @return array{path:string,title:string,slug:string,html:string,blocks:array,featured_image_url:string,featured_image_alt:string}
	 */
	public static function export_page( $post, $options = array() ) {
		$fragment = self::render_blocks_to_html( $post->post_content );
		$html     = $fragment;
		if ( ! empty( $options['document'] ) ) {
			$html = self::wrap_document( $post, $fragment );
		}
		$featured = StanPress_Media::featured_image_state( $post->ID );
		return array(
			'path'               => self::path_for_page( $post ),
			'title'              => get_the_title( $post ),
			'slug'               => $post->post_name,
			'html'               => $html,
			'blocks'             => self::summarize_blocks( $post->post_content ),
			// Effective featured image (remote IA hotlink or local
			// attachment URL); '' when none. Document exports also
			// carry it as og:image / twitter:image (wrap_document).
			'featured_image_url' => $featured['url'],
			'featured_image_alt' => $featured['alt'],
		);
	}

	/**
	 * Wrap a fragment in a standalone HTML document, including the
	 * site-wide CSS/JS the user stored through the injection store.
	 *
	 * The stored CSS/JS is the site owner's own code for their own static
	 * site, authored in this single-user local app; it is printed verbatim
	 * by design (that is the point of the injection store).
	 *
	 * @param WP_Post $post     Page post object.
	 * @param string  $fragment Rendered HTML fragment.
	 * @return string Full HTML document.
	 */
	public static function wrap_document( $post, $fragment ) {
		$injection = StanPress::get_injection();
		$lines     = array(
			'<!DOCTYPE html>',
			'<html lang="' . esc_attr( get_bloginfo( 'language' ) ) . '">',
			'<head>',
			'<meta charset="utf-8">',
			'<meta name="viewport" content="width=device-width, initial-scale=1">',
			'<title>' . esc_html( get_the_title( $post ) ) . '</title>',
		);
		$featured = StanPress_Media::featured_image_state( $post->ID );
		if ( '' !== $featured['url'] ) {
			// Social-card image: for a remote featured image this is
			// the archive.org hotlink itself (no local copy exists).
			$lines[] = '<meta property="og:image" content="' . esc_url( $featured['url'] ) . '">';
			if ( '' !== $featured['alt'] ) {
				$lines[] = '<meta property="og:image:alt" content="' . esc_attr( $featured['alt'] ) . '">';
			}
			$lines[] = '<meta name="twitter:card" content="summary_large_image">';
			$lines[] = '<meta name="twitter:image" content="' . esc_url( $featured['url'] ) . '">';
			if ( '' !== $featured['alt'] ) {
				$lines[] = '<meta name="twitter:image:alt" content="' . esc_attr( $featured['alt'] ) . '">';
			}
		}
		if ( '' !== $injection['css'] ) {
			$lines[] = '<style data-stanpress-injection="css">';
			$lines[] = $injection['css'];
			$lines[] = '</style>';
		}
		if ( '' !== $injection['js_head'] ) {
			$lines[] = '<script data-stanpress-injection="js-head">';
			$lines[] = $injection['js_head'];
			$lines[] = '</script>';
		}
		$lines[] = '</head>';
		$lines[] = '<body>';
		$lines[] = $fragment;
		if ( '' !== $injection['js_footer'] ) {
			$lines[] = '<script data-stanpress-injection="js-footer">';
			$lines[] = $injection['js_footer'];
			$lines[] = '</script>';
		}
		$lines[] = '</body>';
		$lines[] = '</html>';
		return implode( "\n", $lines ) . "\n";
	}
}
