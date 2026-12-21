<?php
/**
 * StanPress Beyond — REST routes (WordPress core overlay).
 *
 * The stanpress/v1 namespace is the contract between this WordPress core
 * and the Tauri host app (GitHub sync, Internet Archive upload, static
 * export). Every route requires an authenticated user with a real
 * capability — there are no public routes. In the shipped app the only
 * user is the site owner, auto-logged-in inside local WordPress
 * Playground; the capability checks keep that true even if the instance
 * is ever reachable by someone else.
 *
 * Routes:
 *   GET  stanpress/v1/health
 *   GET  stanpress/v1/site-profile            POST stanpress/v1/site-profile
 *   GET  stanpress/v1/pages
 *   GET  stanpress/v1/pages/{id}/blocks       POST stanpress/v1/pages/{id}/blocks
 *   POST stanpress/v1/pages/import
 *   GET  stanpress/v1/pages/{id}/export       (?document=1 for a full HTML doc)
 *   GET  stanpress/v1/assets/injection        POST stanpress/v1/assets/injection
 *   POST stanpress/v1/media/insert        (pure hotlink, attachment_id 0)
 *   GET|POST|DELETE stanpress/v1/featured-image  (remote hotlink meta)
 *   POST stanpress/v1/featured-image/clear
 *   GET  stanpress/v1/media/outbox            POST stanpress/v1/media/outbox/ack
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
 * Registers and serves the stanpress/v1 REST namespace.
 */
class StanPress_REST {

	/**
	 * Hook registration. Called from StanPress::bootstrap().
	 */
	public static function register_hooks() {
		add_action( 'rest_api_init', array( __CLASS__, 'register_routes' ) );
	}

	/**
	 * Permission callback factory: one capability per route group.
	 *
	 * @param string $capability Required capability.
	 * @return callable
	 */
	private static function requires( $capability ) {
		return static function () use ( $capability ) {
			return current_user_can( $capability );
		};
	}

	/**
	 * Register every stanpress/v1 route.
	 */
	public static function register_routes() {
		$ns = StanPress::REST_NAMESPACE;

		register_rest_route(
			$ns,
			'/health',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( __CLASS__, 'health' ),
				'permission_callback' => self::requires( 'read' ),
			)
		);

		register_rest_route(
			$ns,
			'/site-profile',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					'callback'            => array( __CLASS__, 'get_site_profile' ),
					'permission_callback' => self::requires( 'edit_pages' ),
				),
				array(
					'methods'             => WP_REST_Server::EDITABLE,
					'callback'            => array( __CLASS__, 'update_site_profile' ),
					'permission_callback' => self::requires( 'manage_options' ),
				),
			)
		);

		register_rest_route(
			$ns,
			'/pages',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( __CLASS__, 'list_pages' ),
				'permission_callback' => self::requires( 'edit_pages' ),
			)
		);

		register_rest_route(
			$ns,
			'/pages/import',
			array(
				'methods'             => WP_REST_Server::CREATABLE,
				'callback'            => array( __CLASS__, 'import_page' ),
				'permission_callback' => self::requires( 'edit_pages' ),
				'args'                => array(
					'path'  => array( 'required' => true, 'type' => 'string' ),
					'html'  => array( 'required' => true, 'type' => 'string' ),
					'title' => array( 'type' => 'string' ),
					'sha'   => array( 'type' => 'string' ),
				),
			)
		);

		register_rest_route(
			$ns,
			'/pages/(?P<id>\d+)/blocks',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					'callback'            => array( __CLASS__, 'get_page_blocks' ),
					'permission_callback' => self::requires( 'edit_pages' ),
				),
				array(
					'methods'             => WP_REST_Server::EDITABLE,
					'callback'            => array( __CLASS__, 'update_page_blocks' ),
					'permission_callback' => self::requires( 'edit_pages' ),
				),
			)
		);

		register_rest_route(
			$ns,
			'/pages/(?P<id>\d+)/export',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( __CLASS__, 'export_page' ),
				'permission_callback' => self::requires( 'edit_pages' ),
				'args'                => array(
					'document' => array( 'type' => 'boolean', 'default' => false ),
				),
			)
		);

		register_rest_route(
			$ns,
			'/assets/injection',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					'callback'            => array( __CLASS__, 'get_injection' ),
					'permission_callback' => self::requires( 'edit_pages' ),
				),
				array(
					'methods'             => WP_REST_Server::EDITABLE,
					'callback'            => array( __CLASS__, 'update_injection' ),
					'permission_callback' => self::requires( 'manage_options' ),
				),
			)
		);

		register_rest_route(
			$ns,
			'/media/insert',
			array(
				'methods'             => WP_REST_Server::CREATABLE,
				'callback'            => array( __CLASS__, 'insert_media' ),
				'permission_callback' => self::requires( 'upload_files' ),
				'args'                => array(
					'url'           => array( 'required' => true, 'type' => 'string' ),
					'title'         => array( 'type' => 'string' ),
					'alt'           => array( 'type' => 'string' ),
					'caption'       => array( 'type' => 'string' ),
					'source'        => array( 'type' => 'string' ),
					'ia_identifier' => array( 'type' => 'string' ),
				),
			)
		);

		// Remote featured image: pure hotlink in post meta
		// (_stanpress_thumbnail_url/_alt), never an attachment.
		// Core featured_media stays 0 for a remote image; the
		// effective URL is in this route's state and in the
		// stanpress_featured_image_url REST field on posts/pages.
		register_rest_route(
			$ns,
			'/featured-image',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					'callback'            => array( __CLASS__, 'get_featured_image' ),
					'permission_callback' => array( __CLASS__, 'featured_image_permission' ),
					'args'                => array(
						'post_id' => array( 'required' => true, 'type' => 'integer' ),
					),
				),
				array(
					'methods'             => WP_REST_Server::CREATABLE,
					'callback'            => array( __CLASS__, 'set_featured_image' ),
					'permission_callback' => array( __CLASS__, 'featured_image_permission' ),
					'args'                => array(
						'post_id' => array( 'required' => true, 'type' => 'integer' ),
						'url'     => array( 'required' => true, 'type' => 'string' ),
						'alt'     => array( 'type' => 'string' ),
					),
				),
				array(
					'methods'             => WP_REST_Server::DELETABLE,
					'callback'            => array( __CLASS__, 'clear_featured_image' ),
					'permission_callback' => array( __CLASS__, 'featured_image_permission' ),
					'args'                => array(
						'post_id' => array( 'required' => true, 'type' => 'integer' ),
					),
				),
			)
		);

		register_rest_route(
			$ns,
			'/featured-image/clear',
			array(
				'methods'             => WP_REST_Server::CREATABLE,
				'callback'            => array( __CLASS__, 'clear_featured_image' ),
				'permission_callback' => array( __CLASS__, 'featured_image_permission' ),
				'args'                => array(
					'post_id' => array( 'required' => true, 'type' => 'integer' ),
				),
			)
		);

		register_rest_route(
			$ns,
			'/media/outbox',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( __CLASS__, 'get_media_outbox' ),
				'permission_callback' => self::requires( 'upload_files' ),
			)
		);

		register_rest_route(
			$ns,
			'/media/outbox/ack',
			array(
				'methods'             => WP_REST_Server::CREATABLE,
				'callback'            => array( __CLASS__, 'ack_media_outbox' ),
				'permission_callback' => self::requires( 'upload_files' ),
				'args'                => array(
					'ids' => array( 'required' => true, 'type' => 'array' ),
				),
			)
		);
	}

	/**
	 * GET /health — versions the host can assert on at startup.
	 *
	 * @return WP_REST_Response
	 */
	public static function health() {
		global $wp_version;
		return rest_ensure_response(
			array(
				'stanpress_version' => StanPress::VERSION,
				'wordpress_version' => $wp_version,
				'php_version'       => PHP_VERSION,
				'rest_namespace'    => StanPress::REST_NAMESPACE,
				'site_url'          => site_url(),
				'remote_attachment_migration' => get_option( StanPress_Media::MIGRATION_OPTION, null ),
			)
		);
	}

	/**
	 * GET /site-profile.
	 *
	 * @return WP_REST_Response
	 */
	public static function get_site_profile() {
		return rest_ensure_response( StanPress::get_site_profile() );
	}

	/**
	 * POST /site-profile — merge known keys only.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response
	 */
	public static function update_site_profile( $request ) {
		$profile = StanPress::update_site_profile( (array) $request->get_json_params() );
		StanPress::ensure_permalinks();
		return rest_ensure_response( $profile );
	}

	/**
	 * GET /pages — every page with its static path, for host sync.
	 *
	 * @return WP_REST_Response
	 */
	public static function list_pages() {
		$pages = get_posts(
			array(
				'post_type'      => 'page',
				'post_status'    => 'any',
				'posts_per_page' => -1,
				'orderby'        => 'title',
				'order'          => 'ASC',
			)
		);
		$out   = array();
		foreach ( $pages as $page ) {
			$out[] = self::page_state( $page, false );
		}
		return rest_ensure_response( $out );
	}

	/**
	 * Page state array shared by list / blocks / import responses.
	 *
	 * @param WP_Post $page         Page post.
	 * @param bool    $with_content Include serialized block content + rendered HTML.
	 * @return array
	 */
	private static function page_state( $page, $with_content ) {
		$state = array(
			'id'         => (int) $page->ID,
			'title'      => get_the_title( $page ),
			'slug'       => $page->post_name,
			'status'     => $page->post_status,
			'path'       => StanPress_Export::path_for_page( $page ),
			'source_sha' => (string) get_post_meta( $page->ID, '_stanpress_source_sha', true ),
			'modified'   => $page->post_modified_gmt,
			'edit_url'   => get_edit_post_link( $page->ID, 'raw' ),
		);
		if ( $with_content ) {
			$state['content']  = $page->post_content;
			$state['blocks']   = StanPress_Export::summarize_blocks( $page->post_content );
			$state['rendered'] = StanPress_Export::render_blocks_to_html( $page->post_content );
		}
		return $state;
	}

	/**
	 * Resolve the {id} route param to a page or a 404 error.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_Post|WP_Error
	 */
	private static function page_from_request( $request ) {
		$page = get_post( (int) $request['id'] );
		if ( ! $page || 'page' !== $page->post_type ) {
			return new WP_Error( 'stanpress_page_not_found', 'Page not found.', array( 'status' => 404 ) );
		}
		return $page;
	}

	/**
	 * GET /pages/{id}/blocks.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function get_page_blocks( $request ) {
		$page = self::page_from_request( $request );
		if ( is_wp_error( $page ) ) {
			return $page;
		}
		return rest_ensure_response( self::page_state( $page, true ) );
	}

	/**
	 * POST /pages/{id}/blocks — save serialized blocks (and optionally
	 * title / slug / path / status) from the host or the sidebar.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function update_page_blocks( $request ) {
		$page   = self::page_from_request( $request );
		if ( is_wp_error( $page ) ) {
			return $page;
		}
		$params  = (array) $request->get_json_params();
		if ( isset( $params['path'] ) && ! StanPress_Export::is_safe_site_path( $params['path'] ) ) {
			return new WP_Error( 'stanpress_unsafe_path', 'The static-site path must be relative and cannot contain traversal segments.', array( 'status' => 400 ) );
		}
		$postarr = array( 'ID' => $page->ID );
		if ( isset( $params['content'] ) ) {
			$postarr['post_content'] = (string) $params['content'];
		}
		if ( isset( $params['title'] ) ) {
			$postarr['post_title'] = sanitize_text_field( $params['title'] );
		}
		if ( isset( $params['slug'] ) ) {
			$postarr['post_name'] = sanitize_title( $params['slug'] );
		}
		if ( isset( $params['status'] ) ) {
			$postarr['post_status'] = sanitize_key( $params['status'] );
		}
		// wp_slash so block markup is stored byte-identical (see import.php).
		$result = wp_update_post( wp_slash( $postarr ), true );
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		if ( isset( $params['path'] ) ) {
			update_post_meta( $page->ID, '_stanpress_path', trim( $params['path'] ) );
		}
		return rest_ensure_response( self::page_state( get_post( $page->ID ), true ) );
	}

	/**
	 * POST /pages/import — wrap one static file as a page.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function import_page( $request ) {
		$result = StanPress_Import::import_page(
			array(
				'path'  => $request->get_param( 'path' ),
				'html'  => $request->get_param( 'html' ),
				'title' => $request->get_param( 'title' ),
				'sha'   => $request->get_param( 'sha' ),
			)
		);
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		$result['page'] = self::page_state( get_post( $result['post_id'] ), true );
		return rest_ensure_response( $result );
	}

	/**
	 * GET /pages/{id}/export — clean static HTML for publishing.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function export_page( $request ) {
		$page = self::page_from_request( $request );
		if ( is_wp_error( $page ) ) {
			return $page;
		}
		return rest_ensure_response(
			StanPress_Export::export_page(
				$page,
				array( 'document' => (bool) $request->get_param( 'document' ) )
			)
		);
	}

	/**
	 * GET /assets/injection.
	 *
	 * @return WP_REST_Response
	 */
	public static function get_injection() {
		return rest_ensure_response( StanPress::get_injection() );
	}

	/**
	 * POST /assets/injection — store site-wide CSS / JS.
	 *
	 * Stored verbatim: this is the site owner's own code for their own
	 * static site, in a single-user local app (manage_options required).
	 * It is printed on the front-end preview and in document exports.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response
	 */
	public static function update_injection( $request ) {
		$params = (array) $request->get_json_params();
		return rest_ensure_response( StanPress::update_injection( $params ) );
	}

	/**
	 * POST /media/insert — pure-hotlink insert descriptor for a remote
	 * (IA) file. Creates no attachment; attachment_id is always 0
	 * (back-compat shape, see StanPress_Media::insert_remote).
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function insert_media( $request ) {
		$result = StanPress_Media::insert_remote(
			array(
				'url'           => $request->get_param( 'url' ),
				'title'         => $request->get_param( 'title' ),
				'alt'           => $request->get_param( 'alt' ),
				'caption'       => $request->get_param( 'caption' ),
				'source'        => $request->get_param( 'source' ),
				'ia_identifier' => $request->get_param( 'ia_identifier' ),
			)
		);
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * Permission for featured-image routes: edit_post on the target.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return bool
	 */
	public static function featured_image_permission( $request ) {
		$post_id = (int) $request->get_param( 'post_id' );
		return $post_id > 0 && current_user_can( 'edit_post', $post_id );
	}

	/**
	 * GET /featured-image?post_id= — remote/local featured state.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function get_featured_image( $request ) {
		$post_id = (int) $request->get_param( 'post_id' );
		if ( ! get_post( $post_id ) ) {
			return new WP_Error( 'stanpress_post_not_found', 'Post not found.', array( 'status' => 404 ) );
		}
		return rest_ensure_response( StanPress_Media::featured_image_state( $post_id ) );
	}

	/**
	 * POST /featured-image {post_id,url,alt} — set the remote
	 * featured-image hotlink (detaches any local featured image;
	 * creates no attachment).
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function set_featured_image( $request ) {
		$result = StanPress_Media::set_remote_thumbnail(
			(int) $request->get_param( 'post_id' ),
			(string) $request->get_param( 'url' ),
			(string) $request->get_param( 'alt' )
		);
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * DELETE /featured-image {post_id} (or POST /featured-image/clear)
	 * — clear the remote featured-image hotlink.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function clear_featured_image( $request ) {
		$result = StanPress_Media::clear_remote_thumbnail( (int) $request->get_param( 'post_id' ) );
		return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
	}

	/**
	 * GET /media/outbox — uploads waiting for the host to ship to IA/GitHub.
	 *
	 * @return WP_REST_Response
	 */
	public static function get_media_outbox() {
		return rest_ensure_response( StanPress_Media::get_outbox() );
	}

	/**
	 * POST /media/outbox/ack — host confirms entries are shipped.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response
	 */
	public static function ack_media_outbox( $request ) {
		$remaining = StanPress_Media::ack_outbox( (array) $request->get_param( 'ids' ) );
		return rest_ensure_response( array( 'remaining' => $remaining ) );
	}
}
