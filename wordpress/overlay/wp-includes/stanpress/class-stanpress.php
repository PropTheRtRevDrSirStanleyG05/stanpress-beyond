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
require_once ABSPATH . WPINC . '/stanpress/authors.php';
require_once ABSPATH . WPINC . '/stanpress/rest-routes.php';

/**
 * StanPress core integration: bootstrap, options, editor assets.
 */
class StanPress {

	const VERSION        = '0.1.19';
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
		StanPress_Authors::register_hooks();
		self::register_branding_hooks();

		add_action( 'wp_dashboard_setup', array( __CLASS__, 'register_dashboard_widget' ) );
		add_action( 'init', array( __CLASS__, 'register_meta' ) );
		add_action( 'init', array( __CLASS__, 'maybe_auto_admin' ), 1 );
		add_action( 'enqueue_block_editor_assets', array( __CLASS__, 'enqueue_editor_assets' ) );
		add_action( 'wp_enqueue_media', array( __CLASS__, 'enqueue_ia_media_browser' ) );
		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'enqueue_frontend_injection' ) );
		add_action( 'wp_footer', array( __CLASS__, 'print_footer_injection' ) );
		add_filter( 'user_has_cap', array( __CLASS__, 'grant_unfiltered_html' ), 10, 3 );
	}

	/**
	 * StanPress branding for the local instance (logo only).
	 *
	 * Stanley's direction: the WordPress "W" badge becomes a stylised
	 * "S" badge (original artwork, assets/logo.svg in the repo; overlay
	 * copies in wp-includes/images/stanpress-logo{,-mono}.svg) on every
	 * surface of this local editing instance — admin bar, login screen,
	 * admin menu, editor. WordPress credits stay: the admin-bar menu
	 * keeps "About WordPress" / WordPress.org links and the About /
	 * footer text is untouched (GPL attribution).
	 */
	public static function register_branding_hooks() {
		// Priority 11: right after core adds the wp-logo node (10), so
		// the StanPress node keeps the top-left slot in node order.
		add_action( 'admin_bar_menu', array( __CLASS__, 'brand_admin_bar' ), 11 );
		add_action( 'admin_enqueue_scripts', array( __CLASS__, 'enqueue_branding_assets' ) );
		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'enqueue_branding_assets' ) );
		add_action( 'login_enqueue_scripts', array( __CLASS__, 'enqueue_login_branding' ) );
		add_filter( 'login_headerurl', array( __CLASS__, 'login_header_url' ) );
		add_filter( 'login_headertext', array( __CLASS__, 'login_header_text' ) );
		add_action( 'admin_head', array( __CLASS__, 'print_favicon' ) );
		add_action( 'login_head', array( __CLASS__, 'print_favicon' ) );
	}

	/**
	 * URL of the shipped S-badge SVG (colour or single-colour).
	 *
	 * @param bool $mono Single-colour (currentColor) variant.
	 * @return string
	 */
	public static function logo_url( $mono = false ) {
		return includes_url( 'images/stanpress-logo' . ( $mono ? '-mono' : '' ) . '.svg' );
	}

	/**
	 * Inline S badge for the dark admin bar: white ring + S, amber arc,
	 * no disc (mirrors how core's W sits directly on the bar). Geometry
	 * matches assets/logo.svg; core's .ab-icon.svg-icon CSS sizes it.
	 *
	 * @return string SVG markup.
	 */
	private static function logo_svg_inline() {
		return '<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">'
			. '<g fill="none" stroke="#f5f7fc">'
			. '<circle cx="50" cy="50" r="41.5" stroke-width="4.5"/>'
			. '<path d="M82.70 24.45 A41.5 41.5 0 0 1 88.48 65.55" stroke="#ffb020" stroke-width="4.5" stroke-linecap="round"/>'
			. '<g stroke-linecap="butt">'
			. '<path d="M58.32 23.62 A14.5 14.5 0 1 0 57.25 48.06" stroke-width="10.5"/>'
			. '<path d="M42.75 51.94 A14.5 14.5 0 1 1 41.68 76.38" stroke-width="10.5"/>'
			. '<path d="M54.59 28.94 L62.05 18.30" stroke-width="3.5"/>'
			. '<path d="M45.41 71.06 L37.95 81.70" stroke-width="3.5"/>'
			. '</g></g></svg>';
	}

	/**
	 * Replace the admin-bar WordPress logo node with the StanPress S.
	 *
	 * remove_node() only unsets one node, so the wp-logo children are
	 * removed explicitly; "About WordPress" and WordPress.org are then
	 * re-added under the StanPress node so the credits/links survive —
	 * only the logo changes.
	 *
	 * @param WP_Admin_Bar $wp_admin_bar Admin bar instance.
	 */
	public static function brand_admin_bar( $wp_admin_bar ) {
		foreach ( array( 'wp-logo', 'about', 'contribute', 'wp-logo-external', 'wporg', 'documentation', 'learn', 'support-forums', 'feedback' ) as $node_id ) {
			$wp_admin_bar->remove_node( $node_id );
		}

		$wp_admin_bar->add_node(
			array(
				'id'    => 'stanpress-logo',
				'title' => '<span class="ab-icon svg-icon stanpress-logo" aria-hidden="true">'
					. self::logo_svg_inline()
					. '</span><span class="screen-reader-text">'
					. esc_html__( 'StanPress Beyond', 'stanpress' )
					. '</span>',
				'href'  => admin_url( 'stanpress.php' ),
				'meta'  => array(
					'menu_title' => __( 'StanPress Beyond', 'stanpress' ),
				),
			)
		);
		$wp_admin_bar->add_node(
			array(
				'parent' => 'stanpress-logo',
				'id'     => 'stanpress-about',
				'title'  => __( 'About StanPress Beyond', 'stanpress' ),
				'href'   => admin_url( 'stanpress.php' ),
			)
		);
		if ( current_user_can( 'read' ) ) {
			$wp_admin_bar->add_node(
				array(
					'parent' => 'stanpress-logo',
					'id'     => 'about',
					'title'  => __( 'About WordPress' ),
					'href'   => self_admin_url( 'about.php' ),
				)
			);
		}
		$wp_admin_bar->add_group(
			array(
				'parent' => 'stanpress-logo',
				'id'     => 'stanpress-logo-external',
			)
		);
		$wp_admin_bar->add_node(
			array(
				'parent' => 'stanpress-logo-external',
				'id'     => 'wporg',
				'title'  => __( 'WordPress.org' ),
				'href'   => __( 'https://wordpress.org/' ),
			)
		);
	}

	/**
	 * Branding CSS shared by wp-admin, the front-end preview admin bar,
	 * and the block editor. Every selector is scoped to admin chrome
	 * (#wpadminbar / #adminmenu / the editor back button), so the
	 * owner's site content and static export are unaffected.
	 *
	 * @return string CSS.
	 */
	private static function branding_css() {
		$logo = esc_url( self::logo_url() );
		$mono = esc_url( self::logo_url( true ) );
		return '#wpadminbar #wp-admin-bar-stanpress-logo > .ab-item{padding:0 7px;}'
			. '#wpadminbar #wp-admin-bar-stanpress-logo .ab-icon{margin-right:0;}'
			// Native StanPress admin-menu item: S badge instead of the
			// dashicons-admin-site-alt3 glyph from the menu patch.
			. '#adminmenu .menu-icon-stanpress div.wp-menu-image{'
			. 'background:url("' . $logo . '") center/22px 22px no-repeat;}'
			. '#adminmenu .menu-icon-stanpress div.wp-menu-image::before{content:none;}'
			// Legacy Gutenberg top-left logo button (pre-chevrons cores):
			// mono S badge as background, core SVG hidden. In current
			// core the editor header shows a back chevron (functional,
			// left alone) and the admin bar above it carries the S.
			. '.edit-post-fullscreen-mode-close{'
			. 'background:url("' . $mono . '") center/28px 28px no-repeat !important;}'
			. '.edit-post-fullscreen-mode-close svg{visibility:hidden;}';
	}

	/**
	 * Enqueue the branding CSS (admin + front-end admin bar).
	 */
	public static function enqueue_branding_assets() {
		if ( wp_style_is( 'stanpress-branding', 'registered' ) ) {
			return; // Editor screens hit both admin + block-editor hooks.
		}
		wp_register_style( 'stanpress-branding', false, array(), self::VERSION );
		wp_enqueue_style( 'stanpress-branding' );
		wp_add_inline_style( 'stanpress-branding', self::branding_css() );
	}

	/**
	 * Login screen: S badge instead of the WordPress logo.
	 */
	public static function enqueue_login_branding() {
		wp_register_style( 'stanpress-login-branding', false, array(), self::VERSION );
		wp_enqueue_style( 'stanpress-login-branding' );
		wp_add_inline_style(
			'stanpress-login-branding',
			'.login h1 a{background-image:url("' . esc_url( self::logo_url() ) . '");'
			. 'background-size:96px 96px;width:96px;height:96px;}'
		);
	}

	/**
	 * Login logo link target: this local instance, not wordpress.org.
	 *
	 * @return string
	 */
	public static function login_header_url() {
		return home_url( '/' );
	}

	/**
	 * Login logo link text.
	 *
	 * @return string
	 */
	public static function login_header_text() {
		return __( 'StanPress Beyond', 'stanpress' );
	}

	/**
	 * Default favicon for admin/login when no site icon is set (a
	 * user-chosen site icon always wins).
	 */
	public static function print_favicon() {
		if ( function_exists( 'has_site_icon' ) && has_site_icon() ) {
			return;
		}
		echo '<link rel="icon" type="image/svg+xml" href="' . esc_url( self::logo_url() ) . '">' . "\n";
	}

	/**
	 * Official-editor statement (Stanley, 2026-12-18), shown in the
	 * wp-admin Dashboard widget and on the native StanPress screen.
	 *
	 * @return string Translated statement (unescaped; escape on output).
	 */
	public static function official_editor_line() {
		return __( 'StanPress Beyond is the official Website Editor of STANBEYOND, The Stanley Garland Citizen, The Stanley Garland Ministry, and TreganFilms.', 'stanpress' );
	}

	/**
	 * Register the StanPress Beyond Dashboard widget.
	 */
	public static function register_dashboard_widget() {
		wp_add_dashboard_widget(
			'stanpress_beyond_official_editor',
			__( 'StanPress Beyond', 'stanpress' ),
			array( __CLASS__, 'render_dashboard_widget' )
		);
	}

	/**
	 * Render the Dashboard widget: S badge + official-editor line.
	 */
	public static function render_dashboard_widget() {
		echo '<p style="display:flex;align-items:center;gap:12px;margin:0;">';
		echo '<img src="' . esc_url( self::logo_url() ) . '" alt="" width="56" height="56" style="flex:0 0 auto;">';
		echo '<span>' . esc_html( self::official_editor_line() ) . '</span>';
		echo '</p>';
		echo '<p><a href="' . esc_url( admin_url( 'stanpress.php' ) ) . '">'
			. esc_html__( 'Open StanPress Beyond', 'stanpress' ) . '</a></p>';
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

		// Remote featured-image hotlink (pure hotlink, no attachment):
		// exposed in REST so the block editor can read/write it as post
		// meta alongside the stanpress/v1/featured-image route.
		foreach ( array( 'post', 'page' ) as $post_type ) {
			foreach ( array( StanPress_Media::THUMBNAIL_URL_META, StanPress_Media::THUMBNAIL_ALT_META ) as $key ) {
				register_post_meta(
					$post_type,
					$key,
					array(
						'type'          => 'string',
						'single'        => true,
						'show_in_rest'  => true,
						'auth_callback' => static function ( $allowed, $meta_key, $object_id ) { // phpcs:ignore Generic.CodeAnalysis.UnusedFunctionParameter -- auth callback signature.
							return current_user_can( 'edit_post', $object_id );
						},
					)
				);
			}
		}

		// Legacy remote-reference attachment URL: readable/writable in
		// REST (edit_post on the attachment) so old attachments can be
		// inspected/migrated. No new ones are created.
		register_post_meta(
			'attachment',
			StanPress_Media::REMOTE_URL_META,
			array(
				'type'          => 'string',
				'single'        => true,
				'show_in_rest'  => true,
				'auth_callback' => static function ( $allowed, $meta_key, $object_id ) { // phpcs:ignore Generic.CodeAnalysis.UnusedFunctionParameter -- auth callback signature.
					return current_user_can( 'edit_post', $object_id );
				},
			)
		);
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
		// Branding CSS in the editor too (admin bar S + legacy
		// top-left logo button; see branding_css()).
		self::enqueue_branding_assets();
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
				),
				JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT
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
	 * Enqueue the Internet Archive media-browser tab from core.
	 *
	 * Hooked on wp_enqueue_media, which core fires wherever the media
	 * modal is loaded (block editor, classic Add Media, wp-admin media
	 * screens, site editor). The script adds an additive "Internet
	 * Archive" router tab next to Upload files / Media Library — local
	 * media tabs are untouched. It talks to the StanPress host over
	 * postMessage; the host owns the IA session/keys and replies with
	 * metadata + public hotlink URLs only (see ia-media-browser.js).
	 */
	public static function enqueue_ia_media_browser() {
		if ( wp_script_is( 'stanpress-ia-media-browser', 'enqueued' ) ) {
			return;
		}
		wp_enqueue_script(
			'stanpress-ia-media-browser',
			includes_url( 'js/stanpress/ia-media-browser.js' ),
			array( 'media-views', 'wp-api-fetch', 'wp-i18n' ),
			self::VERSION,
			true
		);
		wp_add_inline_script(
			'stanpress-ia-media-browser',
			'window.StanPressIaConfig = ' . wp_json_encode(
				array(
					'version'       => self::VERSION,
					'restNamespace' => self::REST_NAMESPACE,
				),
				JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT
			) . ';',
			'before'
		);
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
		// Plugins (e.g. Orion-Synthexis) contribute their settings —
		// WP options are the source of truth, host mirrors them.
		return apply_filters( 'stanpress_site_profile', $profile );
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
