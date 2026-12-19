<?php
/**
 * StanPress Beyond — core bootstrap (WordPress core overlay).
 *
 * StanPress Beyond embeds WordPress (via WordPress Playground) in a
 * desktop app so a static GitHub site can be edited with Gutenberg and
 * published back as static HTML. The integration is native core, NOT a
 * plugin: this file lives in wp-includes/stanpress/ and is required from
 * wp-settings.php by a small maintained core patch
 * (wordpress/patches/0001-load-stanpress-core.patch). There is no
 * wp-content/plugins/ deliverable, nothing to activate, and no plugin
 * lifecycle to fight — the host app assembles this WordPress tree at
 * build time from a pinned upstream release (wordpress/scripts/assemble.mjs).
 *
 * Security model: this WordPress instance is single-user and local. It
 * runs inside the owner's desktop app (Playground/WASM), is never a
 * public site, and the only account is the owner's admin. Features that
 * would be unsafe on a public multi-user site (unfiltered HTML for the
 * admin, stored CSS/JS injection, SVG uploads, optional auto-login) are
 * scoped to that model, individually gated, and documented where they
 * are implemented. This tree is the local editing core; it is not a website.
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

require_once ABSPATH . WPINC . '/stanpress/export.php';
require_once ABSPATH . WPINC . '/stanpress/import.php';
require_once ABSPATH . WPINC . '/stanpress/media.php';
require_once ABSPATH . WPINC . '/stanpress/rest-routes.php';

/**
 * StanPress core integration: bootstrap, options, editor assets.
 */
class StanPress {

	const VERSION        = '0.1.0';
	const REST_NAMESPACE = 'stanpress/v1';

	const PROFILE_OPTION   = 'stanpress_site_profile';
	const INJECTION_OPTION = 'stanpress_assets_injection';

	/**
	 * Site-profile keys the host may store. Anything else is dropped.
	 *
	 * @var array<int,string>
	 */
	private static $profile_keys = array(
		'repo_owner',
		'repo_name',
		'branch',
		'publish_dir',
		'site_title',
		'site_url',
		'ia_identifier',
	);

	/**
	 * Entry point, called from the wp-settings.php core patch right
	 * before the 'init' action fires — early enough to register every
	 * hook below, late enough that users, options and pluggable
	 * functions are all available.
	 */
	public static function bootstrap() {
		StanPress_REST::register_hooks();
		StanPress_Media::register_hooks();

		add_action( 'init', array( __CLASS__, 'register_meta' ) );
		add_action( 'init', array( __CLASS__, 'maybe_auto_admin' ), 1 );
		add_action( 'enqueue_block_editor_assets', array( __CLASS__, 'enqueue_editor_assets' ) );
		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'enqueue_frontend_injection' ) );
		add_action( 'wp_footer', array( __CLASS__, 'print_footer_injection' ) );
		add_filter( 'user_has_cap', array( __CLASS__, 'grant_unfiltered_html' ), 10, 3 );
	}

	/**
	 * Page meta the host syncs through: original repo path + source SHA.
	 * Exposed in REST so the editor/host can read them via core routes too.
	 */
	public static function register_meta() {
		foreach ( array( '_stanpress_path', '_stanpress_source_sha' ) as $key ) {
			register_post_meta(
				'page',
				$key,
				array(
					'type'          => 'string',
					'single'        => true,
					'show_in_rest'  => true,
					'auth_callback' => static function () {
						return current_user_can( 'edit_pages' );
					},
				)
			);
		}
	}

	/**
	 * Optional auto-login as the (only) administrator.
	 *
	 * OFF unless the host defines STANPRESS_AUTO_ADMIN as true — the
	 * Tauri app does that only in the local Playground blueprint, so the
	 * owner never sees a login screen for their own desktop app. The
	 * constant must never be defined on a network-reachable install:
	 * anyone who can load the page would become admin. That is exactly
	 * why this is a host-supplied constant and not an option or a
	 * default.
	 */
	public static function maybe_auto_admin() {
		if ( ! defined( 'STANPRESS_AUTO_ADMIN' ) || true !== STANPRESS_AUTO_ADMIN ) {
			return;
		}
		if ( is_user_logged_in() || wp_doing_cron() ) {
			return;
		}
		$admins = get_users(
			array(
				'role'    => 'administrator',
				'number'  => 1,
				'orderby' => 'ID',
				'order'   => 'ASC',
				'fields'  => 'ID',
			)
		);
		if ( empty( $admins ) ) {
			return;
		}
		wp_set_current_user( (int) $admins[0] );
		wp_set_auth_cookie( (int) $admins[0], false, is_ssl() );
	}

	/**
	 * Give administrators unfiltered_html.
	 *
	 * Why: StanPress imports the owner's existing static pages as Custom
	 * HTML blocks and must round-trip them byte-identical. Core's kses
	 * filtering on save strips tags/attributes (style, script, iframe,
	 * data-* …) from anyone without unfiltered_html — on multisite that
	 * is everyone but super-admins, and Playground installs can behave
	 * the same way — which would silently corrupt the owner's own pages.
	 * On a public site that filter protects other users from a rogue
	 * author; here there are no other users, the content is the owner's
	 * own site, and the exported HTML is published to their own repo.
	 * Scoped to the administrator role and gated by the
	 * stanpress_allow_unfiltered_html option (default on) so the host
	 * can disable it.
	 *
	 * @param array $allcaps All capabilities of the user.
	 * @param array $caps    Required capabilities (unused).
	 * @param array $args    [capability, user_id, ...] (unused).
	 * @return array
	 */
	public static function grant_unfiltered_html( $allcaps, $caps, $args ) { // phpcs:ignore Generic.CodeAnalysis.UnusedFunctionParameter -- filter signature.
		if ( ! get_option( 'stanpress_allow_unfiltered_html', true ) ) {
			return $allcaps;
		}
		if ( ! empty( $allcaps['administrator'] ) ) {
			$allcaps['unfiltered_html'] = true;
		}
		return $allcaps;
	}

	/**
	 * Pretty permalinks for page URLs (/%postname%/), set once.
	 *
	 * The host blueprint normally configures this at install time; this
	 * is the safety net, called when the site profile is saved — never
	 * on every request.
	 */
	public static function ensure_permalinks() {
		if ( '' === (string) get_option( 'permalink_structure' ) ) {
			update_option( 'permalink_structure', '/%postname%/' );
			flush_rewrite_rules( false );
		}
	}

	/**
	 * Enqueue the Gutenberg sidebar from core (plain JS, no build step).
	 *
	 * The script lives in wp-includes/js/stanpress/ alongside core's own
	 * editor scripts and uses only wp.* globals (wp.plugins, wp.editor,
	 * wp.element, wp.components, wp.data, wp.blocks, wp.apiFetch).
	 */
	public static function enqueue_editor_assets() {
		wp_enqueue_script(
			'stanpress-editor-sidebar',
			includes_url( 'js/stanpress/editor-sidebar.js' ),
			array( 'wp-plugins', 'wp-editor', 'wp-element', 'wp-components', 'wp-data', 'wp-blocks', 'wp-api-fetch', 'wp-i18n' ),
			self::VERSION,
			true
		);
		wp_add_inline_script(
			'stanpress-editor-sidebar',
			'window.StanPressConfig = ' . wp_json_encode(
				array(
					'version'       => self::VERSION,
					'restNamespace' => self::REST_NAMESPACE,
					'siteProfile'   => self::get_site_profile(),
				)
			) . ';',
			'before'
		);

		// Preview the stored site CSS inside the editor canvas too.
		$injection = self::get_injection();
		if ( '' !== $injection['css'] ) {
			wp_register_style( 'stanpress-injection', false, array(), self::VERSION );
			wp_enqueue_style( 'stanpress-injection' );
			wp_add_inline_style( 'stanpress-injection', $injection['css'] );
		}
	}

	/**
	 * Print stored CSS + head JS on the front-end preview.
	 *
	 * Verbatim by design: the owner's own code for their own site
	 * (manage_options required to store it; see rest-routes.php).
	 */
	public static function enqueue_frontend_injection() {
		$injection = self::get_injection();
		if ( '' !== $injection['css'] ) {
			wp_register_style( 'stanpress-injection', false, array(), self::VERSION );
			wp_enqueue_style( 'stanpress-injection' );
			wp_add_inline_style( 'stanpress-injection', $injection['css'] );
		}
		if ( '' !== $injection['js_head'] ) {
			wp_register_script( 'stanpress-injection-head', false, array(), self::VERSION, false );
			wp_enqueue_script( 'stanpress-injection-head' );
			wp_add_inline_script( 'stanpress-injection-head', $injection['js_head'] );
		}
	}

	/**
	 * Print stored footer JS on the front-end preview.
	 */
	public static function print_footer_injection() {
		$injection = self::get_injection();
		if ( '' !== $injection['js_footer'] ) {
			echo '<script data-stanpress-injection="js-footer">' . "\n";
			echo $injection['js_footer'] . "\n"; // phpcs:ignore WordPress.Security.EscapeOutput -- owner's own stored JS, see enqueue_frontend_injection().
			echo '</script>' . "\n";
		}
	}

	/**
	 * @return array Site profile with every known key present.
	 */
	public static function get_site_profile() {
		$stored  = get_option( self::PROFILE_OPTION, array() );
		$profile = array();
		foreach ( self::$profile_keys as $key ) {
			$profile[ $key ] = isset( $stored[ $key ] ) && is_string( $stored[ $key ] ) ? $stored[ $key ] : '';
		}
		if ( '' === $profile['branch'] ) {
			$profile['branch'] = 'main';
		}
		return $profile;
	}

	/**
	 * Merge + sanitize a site-profile update.
	 *
	 * @param array $input Raw input; unknown keys are dropped.
	 * @return array The stored profile.
	 */
	public static function update_site_profile( $input ) {
		$profile = self::get_site_profile();
		foreach ( self::$profile_keys as $key ) {
			if ( isset( $input[ $key ] ) && is_string( $input[ $key ] ) ) {
				$profile[ $key ] = 'site_url' === $key
					? esc_url_raw( $input[ $key ] )
					: sanitize_text_field( $input[ $key ] );
			}
		}
		update_option( self::PROFILE_OPTION, $profile, false );
		if ( '' !== $profile['site_title'] ) {
			update_option( 'blogname', $profile['site_title'] );
		}
		return $profile;
	}

	/**
	 * @return array{css:string,js_head:string,js_footer:string}
	 */
	public static function get_injection() {
		$stored = get_option( self::INJECTION_OPTION, array() );
		return array(
			'css'       => isset( $stored['css'] ) && is_string( $stored['css'] ) ? $stored['css'] : '',
			'js_head'   => isset( $stored['js_head'] ) && is_string( $stored['js_head'] ) ? $stored['js_head'] : '',
			'js_footer' => isset( $stored['js_footer'] ) && is_string( $stored['js_footer'] ) ? $stored['js_footer'] : '',
		);
	}

	/**
	 * Store CSS/JS injection verbatim (owner's own code; the REST route
	 * and admin screen both require manage_options + nonce/capability).
	 *
	 * @param array $input Raw input with any of css/js_head/js_footer.
	 * @return array{css:string,js_head:string,js_footer:string}
	 */
	public static function update_injection( $input ) {
		$injection = self::get_injection();
		foreach ( array( 'css', 'js_head', 'js_footer' ) as $key ) {
			if ( isset( $input[ $key ] ) && is_string( $input[ $key ] ) ) {
				$injection[ $key ] = $input[ $key ];
			}
		}
		update_option( self::INJECTION_OPTION, $injection, false );
		return $injection;
	}
}
