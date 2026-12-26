<?php
/**
 * StanPress Beyond — author profiles + password-less profile
 * selection (WordPress core overlay).
 *
 * Imported author profiles (detected generically from a static
 * export by the host: author archives, bylines, schema.org Person,
 * wp-json users, Gravatar/local/custom pfps) become real WordPress
 * users in the local Playground instance, with display name, slug,
 * bio, website, socials and avatar (media attachment for a local
 * uploaded pfp, avatar meta hotlink otherwise — the published URL is
 * preserved byte-identical, never rewritten).
 *
 * Password-less switching is LOCAL ONLY: every switch surface and
 * the switch handler itself require the host-defined
 * STANPRESS_AUTO_ADMIN constant (defined only in the local
 * Playground blueprint, same gate as auto-admin). On any
 * network-reachable / live WordPress this code is inert: no switcher
 * UI, no handler, no bypass. Imported users get random passwords
 * that are stored nowhere; profiles preserved in
 * .stanpress/settings.json carry no passwords and no private emails
 * (public email only when it was public in the export or explicitly
 * flagged public here).
 *
 * Copyright (C) 2026 Stanley Garland
 * GPL-2.0-or-later. See class-stanpress.php for the full license.
 *
 * @package StanPress
 * @subpackage Core
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Author profile restore/capture + local profile switcher.
 */
class StanPress_Authors {

	const PROFILE_META   = '_stanpress_author_profile';
	const AVATAR_URL     = '_stanpress_avatar_url';
	const AVATAR_PATH    = '_stanpress_avatar_path';
	const AVATAR_ATTACH  = '_stanpress_avatar_attachment_id';
	const SOCIALS_META   = '_stanpress_socials';
	const SOURCES_META   = '_stanpress_author_sources';
	const PUBLIC_EMAIL   = '_stanpress_public_email';
	const SELECTION_OPT  = 'stanpress_selected_author_slug';
	const ORIGINAL_COOKIE = 'stanpress_original_admin';

	/**
	 * Hook registration. Called from StanPress::bootstrap().
	 */
	public static function register_hooks() {
		add_filter( 'get_avatar_data', array( __CLASS__, 'avatar_data' ), 10, 2 );
		add_filter( 'get_avatar', array( __CLASS__, 'avatar_html' ), 10, 5 );
		add_action( 'admin_bar_menu', array( __CLASS__, 'switcher_admin_bar' ), 90 );
		add_action( 'admin_post_stanpress_switch_user', array( __CLASS__, 'handle_switch' ) );
		add_action( 'admin_notices', array( __CLASS__, 'users_screen_switcher' ) );
		add_filter( 'user_row_actions', array( __CLASS__, 'user_row_action' ), 10, 2 );
		add_filter( 'wp_insert_post_data', array( __CLASS__, 'default_new_post_author' ), 10, 2 );
		add_action( 'admin_enqueue_scripts', array( __CLASS__, 'switcher_assets' ) );
		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'switcher_assets' ) );
	}

	/**
	 * The one gate for password-less switching: the host defined
	 * STANPRESS_AUTO_ADMIN for this local Playground instance.
	 * Never true on a live/remote WordPress.
	 *
	 * @return bool
	 */
	public static function switching_allowed() {
		return defined( 'STANPRESS_AUTO_ADMIN' ) && true === STANPRESS_AUTO_ADMIN;
	}

	/**
	 * Initials for the fallback avatar (only when no pfp exists).
	 *
	 * @param string $name Display name.
	 * @return string
	 */
	public static function initials( $name ) {
		$parts = preg_split( '/\s+/', trim( (string) $name ) );
		$parts = array_values( array_filter( (array) $parts ) );
		if ( ! $parts ) {
			return '?';
		}
		if ( 1 === count( $parts ) ) {
			return strtoupper( substr( $parts[0], 0, 2 ) );
		}
		return strtoupper( substr( $parts[0], 0, 1 ) . substr( end( $parts ), 0, 1 ) );
	}

	/**
	 * get_avatar_data: imported pfp wins (exact hotlink URL from the
	 * export, or the local media attachment); initials SVG only when
	 * an imported profile has no pfp at all. Other users keep core
	 * Gravatar behavior untouched.
	 *
	 * @param array $args        Avatar args.
	 * @param mixed $id_or_email User id / email / object.
	 * @return array
	 */
	public static function avatar_data( $args, $id_or_email ) {
		$user = null;
		if ( is_numeric( $id_or_email ) ) {
			$user = get_user_by( 'id', (int) $id_or_email );
		} elseif ( $id_or_email instanceof WP_User ) {
			$user = $id_or_email;
		} elseif ( $id_or_email instanceof WP_Post ) {
			$user = get_user_by( 'id', (int) $id_or_email->post_author );
		} elseif ( is_string( $id_or_email ) && is_email( $id_or_email ) ) {
			$user = get_user_by( 'email', $id_or_email );
		}
		if ( ! $user ) {
			return $args;
		}
		$attach_id = (int) get_user_meta( $user->ID, self::AVATAR_ATTACH, true );
		$url       = (string) get_user_meta( $user->ID, self::AVATAR_URL, true );
		if ( $attach_id ) {
			$attach_url = wp_get_attachment_url( $attach_id );
			if ( $attach_url ) {
				$args['url']          = $attach_url;
				$args['found_avatar'] = true;
				return $args;
			}
		}
		if ( '' !== $url ) {
			$args['url']          = $url;
			$args['found_avatar'] = true;
			return $args;
		}
		if ( get_user_meta( $user->ID, self::PROFILE_META, true ) ) {
			$initials = self::initials( $user->display_name );
			$svg      = '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96">'
				. '<rect width="96" height="96" fill="#334155"/>'
				. '<text x="48" y="60" font-family="sans-serif" font-size="36" '
				. 'fill="#f8fafc" text-anchor="middle">' . esc_html( $initials ) . '</text></svg>';
			$args['url']          = 'data:image/svg+xml;base64,' . base64_encode( $svg ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode -- initials avatar data URI.
			$args['found_avatar'] = true;
		}
		return $args;
	}

	/**
	 * get_avatar HTML (local instance only): an imported profile
	 * with no pfp renders an initials badge (core esc_url strips
	 * data: avatar URLs, so an <img> cannot carry it); a pfp that
	 * fails to load (offline Gravatar/hotlink) falls back to the
	 * same initials instead of a broken-image icon. The preserved
	 * pfp URL itself is never rewritten.
	 *
	 * @param string $avatar      Avatar HTML.
	 * @param mixed  $id_or_email User id / email / object.
	 * @param int    $size        Requested size.
	 * @param string $default     Default avatar (unused).
	 * @param string $alt         Alt text (unused).
	 * @return string
	 */
	public static function avatar_html( $avatar, $id_or_email, $size, $default, $alt ) { // phpcs:ignore Generic.CodeAnalysis.UnusedFunctionParameter -- filter signature.
		if ( ! self::switching_allowed() ) {
			return $avatar;
		}
		$user = null;
		if ( is_numeric( $id_or_email ) ) {
			$user = get_user_by( 'id', (int) $id_or_email );
		} elseif ( $id_or_email instanceof WP_User ) {
			$user = $id_or_email;
		} elseif ( $id_or_email instanceof WP_Post ) {
			$user = get_user_by( 'id', (int) $id_or_email->post_author );
		}
		if ( ! $user || ( ! get_user_meta( $user->ID, self::PROFILE_META, true )
			&& ! in_array( 'administrator', (array) $user->roles, true ) ) ) {
			return $avatar;
		}
		$initials = self::initials( $user->display_name );
		$px       = max( 16, (int) $size );
		$has_pfp  = '' !== (string) get_user_meta( $user->ID, self::AVATAR_URL, true )
			|| (int) get_user_meta( $user->ID, self::AVATAR_ATTACH, true );
		if ( ! $has_pfp ) {
			return '<span class="avatar avatar-' . $px
				. ' photo stanpress-initials-avatar" role="img" aria-label="'
				. esc_attr( $user->display_name ) . '" style="display:inline-flex;'
				. 'align-items:center;justify-content:center;width:' . $px . 'px;height:'
				. $px . 'px;border-radius:50%;background:#334155;color:#f8fafc;'
				. 'font-size:' . max( 10, (int) round( $px * 0.42 ) ) . 'px;font-weight:600;">'
				. esc_html( $initials ) . '</span>';
		}
		$svg = '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96">'
			. '<rect width="96" height="96" fill="#334155"/>'
			. '<text x="48" y="60" font-family="sans-serif" font-size="36" '
			. 'fill="#f8fafc" text-anchor="middle">' . esc_html( $initials ) . '</text></svg>';
		$fallback = 'data:image/svg+xml;base64,' . base64_encode( $svg ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode -- initials fallback data URI.
		return str_replace(
			'<img ',
			'<img onerror="this.onerror=null;this.src=\'' . esc_attr( $fallback ) . '\';" ',
			$avatar
		);
	}

	/**
	 * Create/update WP users from sanitized profiles, assign their
	 * imported pages, remember the selected profile. Idempotent:
	 * re-running with the same profiles changes nothing observable.
	 * Existing administrators are never downgraded; inferred roles
	 * are capped at author (export evidence alone never grants
	 * editor/admin); a captured role from the owner's own WordPress
	 * is preserved. Passwords: random, stored nowhere. Emails:
	 * public email when provided, else a non-deliverable local
	 * placeholder (WordPress requires a unique address).
	 *
	 * @param array       $profiles  Sanitized author profiles.
	 * @param string|null $selection Selected author slug, if any.
	 * @param string      $source    inferred|captured|merged.
	 * @return array{users:int,created:int,assigned:int,selection:?string}
	 */
	public static function restore_profiles( $profiles, $selection = null, $source = 'inferred' ) {
		$result = array( 'users' => 0, 'created' => 0, 'assigned' => 0, 'selection' => null );
		if ( ! is_array( $profiles ) ) {
			return $result;
		}
		$cap_role = ( 'inferred' === $source );
		foreach ( $profiles as $profile ) {
			if ( ! is_array( $profile ) || empty( $profile['slug'] ) ) {
				continue;
			}
			$slug = sanitize_title( (string) $profile['slug'] );
			if ( '' === $slug ) {
				continue;
			}
			$user = get_user_by( 'slug', $slug );
			if ( ! $user ) {
				$user = get_user_by( 'login', $slug );
			}
			if ( ! $user && ! empty( $profile['publicEmail'] ) && is_email( $profile['publicEmail'] ) ) {
				$user = get_user_by( 'email', $profile['publicEmail'] );
			}
			$role = isset( $profile['role'] ) ? sanitize_key( (string) $profile['role'] ) : 'contributor';
			if ( ! in_array( $role, array( 'administrator', 'editor', 'author', 'contributor', 'subscriber' ), true ) ) {
				$role = 'contributor';
			}
			if ( $cap_role && in_array( $role, array( 'administrator', 'editor' ), true ) ) {
				$role = 'author';
			}
			$display = isset( $profile['displayName'] ) && '' !== trim( (string) $profile['displayName'] )
				? sanitize_text_field( (string) $profile['displayName'] ) : $slug;
			$data = array(
				'display_name' => $display,
				'nickname'     => isset( $profile['nickname'] ) && '' !== (string) $profile['nickname']
					? sanitize_text_field( (string) $profile['nickname'] ) : $display,
				'first_name'   => isset( $profile['firstName'] ) ? sanitize_text_field( (string) $profile['firstName'] ) : '',
				'last_name'    => isset( $profile['lastName'] ) ? sanitize_text_field( (string) $profile['lastName'] ) : '',
				'description'  => isset( $profile['bio'] ) ? sanitize_textarea_field( (string) $profile['bio'] ) : '',
				'user_url'     => isset( $profile['url'] ) ? esc_url_raw( (string) $profile['url'] ) : '',
			);
			if ( $user ) {
				$data['ID'] = $user->ID;
				// Never downgrade an existing administrator, and never
				// touch an existing password or private email.
				if ( ! in_array( 'administrator', (array) $user->roles, true ) ) {
					$data['role'] = $role;
				}
				if ( ! empty( $profile['publicEmail'] ) && is_email( $profile['publicEmail'] ) ) {
					$data['user_email'] = $profile['publicEmail'];
				}
				$user_id = wp_update_user( $data );
			} else {
				$login = $slug;
				$n     = 2;
				while ( username_exists( $login ) ) {
					$login = $slug . '-' . $n++;
				}
				$data['user_login']   = $login;
				$data['user_nicename'] = $slug;
				$data['user_pass']    = wp_generate_password( 32, true, true );
				$data['user_email']   = ! empty( $profile['publicEmail'] ) && is_email( $profile['publicEmail'] )
					? $profile['publicEmail'] : $slug . '@stanpress.local';
				$data['role']         = $role;
				$user_id              = wp_insert_user( $data );
				if ( ! is_wp_error( $user_id ) ) {
					$result['created']++;
				}
			}
			if ( is_wp_error( $user_id ) || ! $user_id ) {
				continue;
			}
			$user_id = (int) $user_id;
			$result['users']++;
			update_user_meta( $user_id, self::PROFILE_META, 1 );
			if ( ! empty( $profile['publicEmail'] ) ) {
				update_user_meta( $user_id, self::PUBLIC_EMAIL, 1 );
			}
			if ( isset( $profile['socials'] ) && is_array( $profile['socials'] ) ) {
				$socials = array();
				foreach ( $profile['socials'] as $key => $url ) {
					$clean = esc_url_raw( (string) $url );
					if ( '' !== $clean ) {
						$socials[ sanitize_key( (string) $key ) ] = $clean;
					}
				}
				update_user_meta( $user_id, self::SOCIALS_META, $socials );
			}
			if ( isset( $profile['sources'] ) && is_array( $profile['sources'] ) ) {
				update_user_meta(
					$user_id,
					self::SOURCES_META,
					array_values( array_map( 'sanitize_key', array_map( 'strval', $profile['sources'] ) ) )
				);
			}
			// Avatar: exact URL in meta (hotlink preserved); a local
			// uploaded pfp the host wrote into uploads becomes a real
			// media attachment as well.
			if ( isset( $profile['avatar'] ) && is_array( $profile['avatar'] )
				&& ! empty( $profile['avatar']['url'] ) ) {
				update_user_meta( $user_id, self::AVATAR_URL, esc_url_raw( (string) $profile['avatar']['url'] ) );
				if ( ! empty( $profile['avatar']['path'] ) ) {
					update_user_meta( $user_id, self::AVATAR_PATH, (string) $profile['avatar']['path'] );
					self::register_local_avatar( $user_id, (string) $profile['avatar']['path'], $display );
				}
			}
			// Assign imported pages/posts to this author.
			if ( isset( $profile['postPaths'] ) && is_array( $profile['postPaths'] ) ) {
				foreach ( $profile['postPaths'] as $path ) {
					$found = get_posts(
						array(
							'post_type'      => array( 'page', 'post' ),
							'post_status'    => 'any',
							'posts_per_page' => 1,
							'meta_key'       => '_stanpress_path', // phpcs:ignore WordPress.DB.SlowDBQuery -- local single-user instance.
							'meta_value'     => (string) $path, // phpcs:ignore WordPress.DB.SlowDBQuery
						)
					);
					if ( $found && (int) $found[0]->post_author !== $user_id ) {
						wp_update_post(
							array(
								'ID'          => $found[0]->ID,
								'post_author' => $user_id,
							)
						);
						$result['assigned']++;
					}
				}
			}
		}
		if ( null !== $selection && '' !== (string) $selection ) {
			$slug = sanitize_title( (string) $selection );
			if ( get_user_by( 'slug', $slug ) ) {
				update_option( self::SELECTION_OPT, $slug );
				$result['selection'] = $slug;
			}
		}
		return $result;
	}

	/**
	 * Register a local pfp file (written byte-identical by the host
	 * into wp-content/uploads/stanpress-avatars/) as a media
	 * attachment and point the user at it. No-op when the file is
	 * not there yet — the avatar URL meta hotlink still applies.
	 *
	 * @param int    $user_id     User id.
	 * @param string $repo_path   Repo-relative avatar path.
	 * @param string $display     Display name for the attachment title.
	 */
	private static function register_local_avatar( $user_id, $repo_path, $display ) {
		$uploads  = wp_upload_dir();
		$basename = basename( $repo_path );
		$file     = trailingslashit( $uploads['basedir'] ) . 'stanpress-avatars/' . $basename;
		if ( ! file_exists( $file ) ) {
			return;
		}
		$existing = get_posts(
			array(
				'post_type'      => 'attachment',
				'post_status'    => 'inherit',
				'posts_per_page' => 1,
				'meta_key'       => '_stanpress_avatar_path', // phpcs:ignore WordPress.DB.SlowDBQuery -- local single-user instance.
				'meta_value'     => $repo_path, // phpcs:ignore WordPress.DB.SlowDBQuery
			)
		);
		if ( $existing ) {
			update_user_meta( $user_id, self::AVATAR_ATTACH, (int) $existing[0]->ID );
			return;
		}
		$filetype = wp_check_filetype( $basename );
		$attach_id = wp_insert_attachment(
			array(
				'post_mime_type' => $filetype['type'] ? $filetype['type'] : 'image/png',
				'post_title'     => $display . ' profile picture',
				'post_status'    => 'inherit',
			),
			$file,
			0,
			true
		);
		if ( is_wp_error( $attach_id ) || ! $attach_id ) {
			return;
		}
		update_post_meta( $attach_id, '_stanpress_avatar_path', $repo_path );
		update_attached_file( $attach_id, $file );
		if ( ! function_exists( 'wp_generate_attachment_metadata' ) ) {
			require_once ABSPATH . 'wp-admin/includes/image.php';
		}
		$meta = wp_generate_attachment_metadata( $attach_id, $file );
		if ( is_array( $meta ) ) {
			wp_update_attachment_metadata( $attach_id, $meta );
		}
		update_user_meta( $user_id, self::AVATAR_ATTACH, (int) $attach_id );
	}

	/**
	 * Capture author profiles for .stanpress/settings.json. The
	 * bootstrap Playground admin (login "admin", no imported
	 * profile, authored no imported pages) is not a site author and
	 * is skipped. Private emails and passwords never leave WP:
	 * publicEmail only when flagged public.
	 *
	 * @return array<int,array> Sanitized profile arrays.
	 */
	public static function capture_profiles() {
		$out = array();
		foreach ( get_users( array( 'orderby' => 'user_nicename' ) ) as $user ) {
			$paths = array();
			foreach ( get_posts(
				array(
					'post_type'      => array( 'page', 'post' ),
					'post_status'    => 'any',
					'posts_per_page' => -1,
					'author'         => $user->ID,
					'meta_key'       => '_stanpress_path', // phpcs:ignore WordPress.DB.SlowDBQuery -- local single-user instance.
				)
			) as $post ) {
				$path = (string) get_post_meta( $post->ID, '_stanpress_path', true );
				if ( '' !== $path ) {
					$paths[] = $path;
				}
			}
			sort( $paths );
			$is_profile = (bool) get_user_meta( $user->ID, self::PROFILE_META, true );
			if ( ! $is_profile && 'admin' === $user->user_login ) {
				// Bootstrap Playground admin, not a site author — even
				// though listing pages import under it. A real site
				// administrator profile carries PROFILE_META (imported)
				// or a different login (created in Users).
				continue;
			}
			$roles   = array_values( (array) $user->roles );
			$profile = array(
				'slug'        => $user->user_nicename,
				'displayName' => $user->display_name,
				'role'        => $roles ? $roles[0] : 'subscriber',
				'socials'     => (array) get_user_meta( $user->ID, self::SOCIALS_META, true ),
				'sources'     => array_values(
					array_unique(
						array_merge(
							(array) get_user_meta( $user->ID, self::SOURCES_META, true ),
							array( 'captured' )
						)
					)
				),
				'postPaths'   => $paths,
			);
			sort( $profile['sources'] );
			if ( '' !== (string) $user->first_name ) {
				$profile['firstName'] = $user->first_name;
			}
			if ( '' !== (string) $user->last_name ) {
				$profile['lastName'] = $user->last_name;
			}
			if ( '' !== (string) $user->nickname && $user->nickname !== $user->display_name ) {
				$profile['nickname'] = $user->nickname;
			}
			if ( '' !== (string) $user->description ) {
				$profile['bio'] = $user->description;
			}
			if ( '' !== (string) $user->user_url ) {
				$profile['url'] = $user->user_url;
			}
			$avatar_url  = (string) get_user_meta( $user->ID, self::AVATAR_URL, true );
			$avatar_path = (string) get_user_meta( $user->ID, self::AVATAR_PATH, true );
			if ( '' !== $avatar_url ) {
				$profile['avatar'] = array(
					'url'    => $avatar_url,
					'source' => false !== strpos( $avatar_url, 'gravatar.com' )
						? 'gravatar' : ( '' !== $avatar_path ? 'local' : 'remote' ),
				);
				if ( '' !== $avatar_path ) {
					$profile['avatar']['path'] = $avatar_path;
				}
			}
			if ( get_user_meta( $user->ID, self::PUBLIC_EMAIL, true )
				&& is_email( $user->user_email ) ) {
				$profile['publicEmail'] = $user->user_email;
			}
			$out[] = $profile;
		}
		usort(
			$out,
			static function ( $a, $b ) {
				return strcmp( $a['slug'], $b['slug'] );
			}
		);
		return $out;
	}

	/**
	 * Selected author slug persisted for this site ('' = none/admin).
	 *
	 * @return string
	 */
	public static function selected_slug() {
		return (string) get_option( self::SELECTION_OPT, '' );
	}

	/**
	 * Switch URL for a user (nonce-protected, local only).
	 *
	 * @param int $user_id Target user.
	 * @return string
	 */
	private static function switch_url( $user_id ) {
		$redirect = isset( $_SERVER['REQUEST_URI'] ) // phpcs:ignore WordPress.Security.ValidatedSanitizedInput -- sanitized below via wp_validate_redirect on use.
			? sanitize_text_field( wp_unslash( $_SERVER['REQUEST_URI'] ) ) : admin_url();
		return wp_nonce_url(
			add_query_arg(
				array(
					'action'      => 'stanpress_switch_user',
					'user_id'     => (int) $user_id,
					'redirect_to' => rawurlencode( $redirect ),
				),
				admin_url( 'admin-post.php' )
			),
			'stanpress_switch_user'
		);
	}

	/**
	 * Users offered in the switcher: imported profiles plus the
	 * administrator (switch back). Avatar/name/role for each.
	 *
	 * @return WP_User[]
	 */
	private static function switchable_users() {
		$users = array();
		foreach ( get_users( array( 'orderby' => 'display_name' ) ) as $user ) {
			if ( get_user_meta( $user->ID, self::PROFILE_META, true )
				|| in_array( 'administrator', (array) $user->roles, true ) ) {
				$users[] = $user;
			}
		}
		return $users;
	}

	/**
	 * Admin-bar profile switcher (local Playground only, clearly
	 * labeled). One tap switches; administrator entry switches back.
	 *
	 * @param WP_Admin_Bar $wp_admin_bar Admin bar.
	 */
	public static function switcher_admin_bar( $wp_admin_bar ) {
		if ( ! self::switching_allowed() || ! is_user_logged_in() ) {
			return;
		}
		$users = self::switchable_users();
		if ( count( $users ) < 2 ) {
			return;
		}
		$current = wp_get_current_user();
		$wp_admin_bar->add_node(
			array(
				'id'    => 'stanpress-profile-switcher',
				'title' => get_avatar( $current->ID, 20 )
					. '<span class="stanpress-switcher-label">'
					. esc_html( $current->display_name )
					. ' · Local profile</span>',
				'href'  => admin_url( 'users.php' ),
				'meta'  => array(
					'title' => __( 'Switch author profile — local Playground only, no password. Never available on a live site.', 'stanpress' ),
				),
			)
		);
		foreach ( $users as $user ) {
			$roles = array_values( (array) $user->roles );
			$label = get_avatar( $user->ID, 24 ) . ' '
				. esc_html( $user->display_name )
				. ' <span class="stanpress-switcher-role">('
				. esc_html( $roles ? $roles[0] : '' ) . ')</span>'
				. ( $user->ID === $current->ID ? ' ✓' : '' );
			$wp_admin_bar->add_node(
				array(
					'parent' => 'stanpress-profile-switcher',
					'id'     => 'stanpress-switch-' . $user->ID,
					'title'  => $label,
					'href'   => self::switch_url( $user->ID ),
				)
			);
		}
		$wp_admin_bar->add_node(
			array(
				'parent' => 'stanpress-profile-switcher',
				'id'     => 'stanpress-switch-note',
				'title'  => esc_html__( 'Local Playground only — no password. This never bypasses a live/remote site.', 'stanpress' ),
				'href'   => admin_url( 'users.php' ),
			)
		);
	}

	/**
	 * Users-screen switcher cards with pfps (local only).
	 */
	public static function users_screen_switcher() {
		if ( ! self::switching_allowed() || ! function_exists( 'get_current_screen' ) ) {
			return;
		}
		$screen = get_current_screen();
		if ( ! $screen || 'users' !== $screen->id ) {
			return;
		}
		$users = self::switchable_users();
		if ( count( $users ) < 2 ) {
			return;
		}
		$current_id = get_current_user_id();
		echo '<div class="notice notice-info stanpress-profile-switcher"><p><strong>'
			. esc_html__( 'Author profiles — local Playground only, no password', 'stanpress' )
			. '</strong><br>'
			. esc_html__( 'One tap switches who you are editing as in this local copy. New posts default to the selected author. This never bypasses a live/remote site login.', 'stanpress' )
			. '</p><p class="stanpress-profile-cards">';
		foreach ( $users as $user ) {
			$roles = array_values( (array) $user->roles );
			echo '<a class="button stanpress-profile-card" href="'
				. esc_url( self::switch_url( $user->ID ) ) . '">'
				. get_avatar( $user->ID, 32 ) // phpcs:ignore WordPress.Security.EscapeOutput -- core avatar markup.
				. '<span>' . esc_html( $user->display_name )
				. '<small>' . esc_html( $roles ? $roles[0] : '' )
				. ( $user->ID === $current_id ? ' · current' : '' )
				. '</small></span></a> ';
		}
		echo '</p></div>';
	}

	/**
	 * "Switch to" row action on the Users screen (local only).
	 *
	 * @param array   $actions Row actions.
	 * @param WP_User $user    Row user.
	 * @return array
	 */
	public static function user_row_action( $actions, $user ) {
		if ( self::switching_allowed() && $user->ID !== get_current_user_id()
			&& ( get_user_meta( $user->ID, self::PROFILE_META, true )
				|| in_array( 'administrator', (array) $user->roles, true ) ) ) {
			$actions['stanpress_switch'] = '<a href="' . esc_url( self::switch_url( $user->ID ) ) . '">'
				. esc_html__( 'Switch to (local, no password)', 'stanpress' ) . '</a>';
		}
		return $actions;
	}

	/**
	 * Handle a switch. Gates, in order: local-only constant, nonce,
	 * and either current user can manage options or we previously
	 * switched away from an administrator in this browser (cookie)
	 * — so an author can always switch back to admin, but nobody
	 * gains anything on a live site where the constant is absent.
	 */
	public static function handle_switch() {
		if ( ! self::switching_allowed() ) {
			wp_die( esc_html__( 'Profile switching is only available in the local StanPress Playground.', 'stanpress' ), 403 );
		}
		check_admin_referer( 'stanpress_switch_user' );
		$target_id = isset( $_GET['user_id'] ) ? (int) $_GET['user_id'] : 0; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- nonce checked above.
		$target    = $target_id ? get_user_by( 'id', $target_id ) : null;
		if ( ! $target ) {
			wp_die( esc_html__( 'That profile does not exist.', 'stanpress' ), 404 );
		}
		$current     = wp_get_current_user();
		$original_id = isset( $_COOKIE[ self::ORIGINAL_COOKIE ] )
			? (int) $_COOKIE[ self::ORIGINAL_COOKIE ] : 0;
		$can_switch  = current_user_can( 'manage_options' )
			|| ( $original_id && get_user_by( 'id', $original_id )
				&& user_can( $original_id, 'manage_options' ) );
		if ( ! $can_switch ) {
			wp_die( esc_html__( 'Only the local administrator can switch profiles.', 'stanpress' ), 403 );
		}
		if ( in_array( 'administrator', (array) $current->roles, true ) && ! $original_id ) {
			$original_id = $current->ID;
		}
		$is_admin_target = in_array( 'administrator', (array) $target->roles, true );
		wp_clear_auth_cookie();
		wp_set_current_user( $target->ID );
		wp_set_auth_cookie( $target->ID, false, is_ssl() );
		// Persist selection per site: author slug, or '' back at admin.
		update_option(
			self::SELECTION_OPT,
			$is_admin_target ? '' : $target->user_nicename
		);
		$cookie_path = defined( 'COOKIEPATH' ) && COOKIEPATH ? COOKIEPATH : '/';
		if ( $is_admin_target ) {
			setcookie( self::ORIGINAL_COOKIE, '', time() - HOUR_IN_SECONDS, $cookie_path, '', is_ssl(), true );
		} elseif ( $original_id ) {
			setcookie( self::ORIGINAL_COOKIE, (string) $original_id, time() + DAY_IN_SECONDS, $cookie_path, '', is_ssl(), true );
		}
		$redirect = isset( $_GET['redirect_to'] ) // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- nonce checked above.
			? sanitize_text_field( wp_unslash( $_GET['redirect_to'] ) ) : '';
		$redirect = $redirect ? rawurldecode( $redirect ) : admin_url();
		// Authors/contributors cannot open every admin screen; land
		// them somewhere they can work instead of an error page.
		if ( ! $is_admin_target && ! user_can( $target, 'edit_pages' )
			&& false !== strpos( $redirect, 'users.php' ) ) {
			$redirect = admin_url( 'post-new.php' );
		}
		wp_safe_redirect( wp_validate_redirect( $redirect, admin_url() ) );
		exit;
	}

	/**
	 * New posts default to the selected author: at auto-draft
	 * creation (Gutenberg/classic new post) the author is the
	 * selected profile when one is selected for this site. Explicit
	 * author changes afterwards are updates and always win; imported
	 * pages (publish inserts with _stanpress_path) are untouched.
	 *
	 * @param array $data    Slashed post data.
	 * @param array $postarr Raw post array.
	 * @return array
	 */
	public static function default_new_post_author( $data, $postarr ) {
		if ( ! self::switching_allowed() ) {
			return $data;
		}
		if ( ! empty( $postarr['ID'] ) || 'auto-draft' !== ( $data['post_status'] ?? '' ) ) {
			return $data;
		}
		$slug = self::selected_slug();
		if ( '' === $slug ) {
			return $data;
		}
		$author = get_user_by( 'slug', $slug );
		if ( $author && user_can( $author, 'edit_posts' ) ) {
			$data['post_author'] = $author->ID;
		}
		return $data;
	}

	/**
	 * Switcher CSS (admin bar + Users cards), scoped to StanPress
	 * classes so site content/export are unaffected.
	 */
	public static function switcher_assets() {
		if ( ! self::switching_allowed() || ! is_user_logged_in() ) {
			return;
		}
		if ( wp_style_is( 'stanpress-authors', 'registered' ) ) {
			return;
		}
		wp_register_style( 'stanpress-authors', false, array(), StanPress::VERSION );
		wp_enqueue_style( 'stanpress-authors' );
		wp_add_inline_style(
			'stanpress-authors',
			'#wpadminbar #wp-admin-bar-stanpress-profile-switcher .ab-item{display:flex;align-items:center;gap:6px;}'
			. '#wpadminbar #wp-admin-bar-stanpress-profile-switcher img.avatar{border-radius:50%;width:20px;height:20px;}'
			. '#wpadminbar .stanpress-switcher-role{opacity:.75;}'
			. '.stanpress-profile-cards{display:flex;flex-wrap:wrap;gap:8px;}'
			. '.stanpress-profile-card{display:inline-flex !important;align-items:center;gap:8px;height:auto !important;padding:6px 12px 6px 6px !important;}'
			. '.stanpress-profile-card img.avatar{border-radius:50%;}'
			. '.stanpress-profile-card small{display:block;opacity:.75;}'
		);
	}
}
