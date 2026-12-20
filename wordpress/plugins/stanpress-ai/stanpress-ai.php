<?php
/**
 * Plugin Name:       Orion-Synthexis by STANBEYOND
 * Plugin URI:        https://github.com/PropTheRtRevDrSirStanleyG05/stanpress-beyond
 * Description:       Orion-Synthexis, optional client-side Chimera+Pseudo-AI for static sites: the whole website becomes its knowledge pack, plus an optional Knowledge Pack folder. Adds a full client-side coding harness page (ai-chat.html: three-layer Knowledge Packs, virtual workspace, sandboxed verifier, learned skills), a tiny per-page chat box (summarize/ask), and editor autocorrect/autofill/suggestions. No server, no API keys — everything runs in the visitor's browser.
 * Version:           0.5.1
 * Author:            Stanley Garland (STANBEYOND)
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       stanpress-ai
 * Requires at least: 6.3
 * Tested up to:      7.2
 * Requires PHP:      7.4
 *
 * Works standalone on standard WordPress (Settings > Orion-Synthexis,
 * [stanpress_ai_chat] shortcode / block, per-page widget, Gutenberg
 * editor help) and bundled with StanPress Beyond for static export.
 * No StanPress core is required: the stanpress_site_profile filter is
 * a no-op when the host export is absent. Optional and inactive by
 * default in StanPress Beyond; when inactive (or not exported), the
 * published site has zero Orion-Synthexis footprint.
 *
 * Orion-Synthexis is an Educational AI Technology developed by
 * STANBEYOND / The Stanley Garland Institute. It runs locally in
 * the visitor's browser; personal Knowledge Packs and chats stay on
 * the visitor's device and are never harvested by the website being
 * visited to improve this AI or to help build other AI.
 *
 * Ported mechanisms (BM25, HDC hypervectors, CfC, DEQ, grammar_fix,
 * Damerau-Levenshtein) come from Synthexis KeimKern Studio (MIT).
 * This is the portable subset, not the full Synthexis stack.
 *
 * @package StanPressAI
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'STANPRESS_AI_VERSION', '0.5.1' );
define( 'STANPRESS_AI_DIR', plugin_dir_path( __FILE__ ) );
define( 'STANPRESS_AI_URL', plugin_dir_url( __FILE__ ) );
/** Devs drop extra knowledge files here (md/txt/json/html). */
define( 'STANPRESS_AI_PACK_DIR', WP_CONTENT_DIR . '/stanpress-knowledge-pack' );

class StanPress_AI {

	const OPTION = 'stanpress_ai_settings';

	public static function defaults() {
		return array(
			'chat_page' => true,   // Standard AI Chat UI page on export.
			'widget'    => true,   // Tiny per-page chat box on exported pages.
			'editor'    => true,   // Autocorrect/autofill/suggestions in Gutenberg.
			'site_name'     => '',
			'persona_name'  => 'Orion-Synthexis',
			'persona_voice' => '',
		);
	}

	public static function settings() {
		$saved = get_option( self::OPTION, array() );
		return array_merge( self::defaults(), is_array( $saved ) ? $saved : array() );
	}

	public static function activate() {
		if ( false === get_option( self::OPTION, false ) ) {
			add_option( self::OPTION, self::defaults() );
		}
	}

	public static function register_hooks() {
		add_action( 'admin_menu', array( __CLASS__, 'admin_menu' ) );
		add_action( 'admin_init', array( __CLASS__, 'register_settings' ) );
		add_action( 'init', array( __CLASS__, 'register_block' ) );
		add_shortcode( 'stanpress_ai_chat', array( __CLASS__, 'chat_shortcode' ) );
		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'enqueue_frontend' ) );
		add_filter( 'body_class', array( __CLASS__, 'body_class' ) );
		add_filter( 'language_attributes', array( __CLASS__, 'html_attributes' ) );
		add_action( 'enqueue_block_editor_assets', array( __CLASS__, 'enqueue_editor' ) );
		add_action( 'rest_api_init', array( __CLASS__, 'register_rest' ) );
		// Static export integration: host reads this via stanpress/v1
		// site-profile additions when the plugin is active.
		add_filter( 'stanpress_site_profile', array( __CLASS__, 'site_profile' ) );
	}

	/* ------------------------------------------------ settings UI */

	public static function admin_menu() {
		add_options_page(
			__( 'Orion-Synthexis', 'stanpress-ai' ),
			__( 'Orion-Synthexis', 'stanpress-ai' ),
			'manage_options',
			'stanpress-ai',
			array( __CLASS__, 'settings_page' )
		);
	}

	public static function register_settings() {
		register_setting(
			'stanpress_ai',
			self::OPTION,
			array( 'sanitize_callback' => array( __CLASS__, 'sanitize_settings' ) )
		);
	}

	public static function sanitize_settings( $input ) {
		$input = is_array( $input ) ? $input : array();
		$name  = isset( $input['persona_name'] )
			? sanitize_text_field( $input['persona_name'] ) : '';
		$voice = isset( $input['persona_voice'] )
			? sanitize_textarea_field( $input['persona_voice'] ) : '';
		// Cap lengths (JS re-sanitizes identically); empty name = default.
		$name  = function_exists( 'mb_substr' ) ? mb_substr( $name, 0, 80 ) : substr( $name, 0, 80 );
		$voice = function_exists( 'mb_substr' ) ? mb_substr( $voice, 0, 500 ) : substr( $voice, 0, 500 );
		return array(
			'chat_page'     => ! empty( $input['chat_page'] ),
			'widget'        => ! empty( $input['widget'] ),
			'editor'        => ! empty( $input['editor'] ),
			'site_name'     => isset( $input['site_name'] ) ? sanitize_text_field( $input['site_name'] ) : '',
			'persona_name'  => ( '' !== trim( $name ) && 'StanPress AI' !== trim( $name ) ) ? trim( $name ) : 'Orion-Synthexis',
			'persona_voice' => trim( preg_replace( '/\s+/', ' ', $voice ) ),
		);
	}

	/** Fixed privacy disclosure (non-removable): visitor Knowledge
	 * Packs and chats live only in the visitor's browser; the static
	 * site being visited never harvests them to improve this AI or
	 * to help build other AI. */
	public static function privacy_disclosure( $persona_name ) {
		return $persona_name . ' runs locally in your browser. '
			. 'Your personal Knowledge Packs and chats stay on your device — '
			. 'the website you are visiting never harvests them to improve '
			. 'this AI or to help build other AI.';
	}

	/** Configured persona for chat page, widget, editor, and export.
	 * Blank or the legacy default 'StanPress AI' resolves to the AI's
	 * original name, Orion-Synthexis; a custom name still overrides. */
	public static function persona() {
		$s = self::settings();
		return array(
			'personaName'  => '' !== trim( (string) $s['persona_name'] )
				&& 'StanPress AI' !== trim( (string) $s['persona_name'] ) ? trim( (string) $s['persona_name'] ) : 'Orion-Synthexis',
			'personaVoice' => trim( (string) $s['persona_voice'] ),
		);
	}

	/**
	 * Inline persona config for the client engine. JSON_HEX_* keeps
	 * persona strings inert inside the <script> element (no tag,
	 * quote, or ampersand breakout); JS renders them as text only.
	 */
	public static function inline_config( $handle ) {
		$json = wp_json_encode(
			self::persona(),
			JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT
		);
		wp_add_inline_script(
			$handle,
			'window.STANPRESS_AI_CONFIG = ' . ( false !== $json ? $json : '{}' ) . ';',
			'before'
		);
	}

	public static function settings_page() {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		$s        = self::settings();
		$pack     = self::knowledge_pack_files();
		$index    = self::build_index();
		$chunks   = count( $index['chunks'] );
		?>
		<div class="wrap">
			<h1><?php esc_html_e( 'Orion-Synthexis (StanPress AI) by STANBEYOND', 'stanpress-ai' ); ?></h1>
			<p><?php esc_html_e( 'Your whole website becomes the AI\'s knowledge pack. Everything runs client-side in the visitor\'s browser — no server, no API keys, works on free static hosting. Answers cite their source pages and decline honestly when the site does not cover a question.', 'stanpress-ai' ); ?></p>
			<p><?php echo esc_html( self::privacy_disclosure( self::persona()['personaName'] ) ); ?></p>
			<p>
				<?php
				printf(
					/* translators: 1: chunk count, 2: extra file count */
					esc_html__( 'Knowledge pack right now: %1$d passages from your pages/posts, plus %2$d extra file(s) in the Knowledge Pack folder.', 'stanpress-ai' ),
					(int) $chunks,
					count( $pack )
				);
				?>
			</p>
			<p><code><?php echo esc_html( STANPRESS_AI_PACK_DIR ); ?></code><br>
			<?php esc_html_e( 'Drop optional extra .md, .txt, .json or .html files there (or a knowledge-pack/ folder in your site repo) and they are indexed too. See docs/stanpress-ai.md.', 'stanpress-ai' ); ?></p>
			<form method="post" action="options.php">
				<?php settings_fields( 'stanpress_ai' ); ?>
				<table class="form-table" role="presentation">
					<tr>
						<th scope="row"><?php esc_html_e( 'AI Chat page', 'stanpress-ai' ); ?></th>
						<td><label><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[chat_page]" value="1" <?php checked( $s['chat_page'] ); ?>>
						<?php esc_html_e( 'Add a standard AI Chat page (ai-chat.html) to the exported site (StanPress Beyond); on standard WordPress use the shortcode/block below', 'stanpress-ai' ); ?></label></td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'Per-page chat box', 'stanpress-ai' ); ?></th>
						<td><label><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[widget]" value="1" <?php checked( $s['widget'] ); ?>>
						<?php esc_html_e( 'Tiny floating chat box on every page (summarize this page / ask)', 'stanpress-ai' ); ?></label></td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'Editor assistance', 'stanpress-ai' ); ?></th>
						<td><label><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[editor]" value="1" <?php checked( $s['editor'] ); ?>>
						<?php esc_html_e( 'Autocorrect, autofill and suggestions while writing in Gutenberg (accept/dismiss, never auto-applied)', 'stanpress-ai' ); ?></label></td>
					</tr>
					<tr>
						<th scope="row"><label for="stanpress-ai-persona-name"><?php esc_html_e( 'Persona name', 'stanpress-ai' ); ?></label></th>
						<td><input id="stanpress-ai-persona-name" type="text" class="regular-text" maxlength="80"
							name="<?php echo esc_attr( self::OPTION ); ?>[persona_name]"
							value="<?php echo esc_attr( self::persona()['personaName'] ); ?>"
							placeholder="Orion-Synthexis">
						<p class="description"><?php esc_html_e( 'Name the chat page, per-page chat box, and editor sidebar use for the AI. Blank resets to Orion-Synthexis, its original name.', 'stanpress-ai' ); ?></p></td>
					</tr>
					<tr>
						<th scope="row"><label for="stanpress-ai-persona-voice"><?php esc_html_e( 'Persona voice / style', 'stanpress-ai' ); ?></label></th>
						<td><textarea id="stanpress-ai-persona-voice" class="large-text" rows="3" maxlength="500"
							name="<?php echo esc_attr( self::OPTION ); ?>[persona_voice]"
							placeholder="<?php esc_attr_e( 'e.g. Warm, brief, and plain-spoken; sign off as the studio assistant.', 'stanpress-ai' ); ?>"><?php echo esc_textarea( $s['persona_voice'] ); ?></textarea>
						<p class="description"><?php esc_html_e( 'Style text shown with the persona in greetings and identity answers on the exported site and in the editor. Plain text only.', 'stanpress-ai' ); ?></p></td>
					</tr>
					<tr>
						<th scope="row"><label for="stanpress-ai-site-name"><?php esc_html_e( 'Site name', 'stanpress-ai' ); ?></label></th>
						<td><input id="stanpress-ai-site-name" type="text" class="regular-text"
							name="<?php echo esc_attr( self::OPTION ); ?>[site_name]"
							value="<?php echo esc_attr( $s['site_name'] ); ?>"
							placeholder="<?php echo esc_attr( get_bloginfo( 'name' ) ); ?>"></td>
					</tr>
				</table>
				<?php submit_button(); ?>
			</form>
			<p><?php esc_html_e( 'Shortcode [stanpress_ai_chat] and the "Orion-Synthexis Chat" block place the chat anywhere; [stanpress_ai_chat harness="yes"] places the full coding harness. Works on standard WordPress with no StanPress core. Deactivate this plugin and exports carry zero Orion-Synthexis footprint.', 'stanpress-ai' ); ?></p>
		</div>
		<?php
	}

	/* ------------------------------------------------ chat surface */

	public static function register_block() {
		register_block_type(
			'stanpress/ai-chat',
			array(
				'api_version'     => 3,
				'title'           => __( 'Orion-Synthexis Chat', 'stanpress-ai' ),
				'category'        => 'widgets',
				'render_callback' => array( __CLASS__, 'chat_shortcode' ),
			)
		);
	}

	public static function chat_shortcode( $atts = array() ) {
		$atts    = shortcode_atts( array( 'harness' => '' ), is_array( $atts ) ? $atts : array(), 'stanpress_ai_chat' );
		$harness = in_array( strtolower( (string) $atts['harness'] ), array( '1', 'yes', 'true' ), true );
		wp_enqueue_script(
			'stanpress-ai',
			STANPRESS_AI_URL . 'assets/stanpress-ai.js',
			array(),
			STANPRESS_AI_VERSION,
			true
		);
		wp_add_inline_script(
			'stanpress-ai',
			'window.STANPRESS_AI_KNOWLEDGE = ' . wp_json_encode( self::build_index(), JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT ) . ';',
			'before'
		);
		self::inline_config( 'stanpress-ai' );
		// Fixed disclosures: persona settings rename the AI but cannot
		// remove who developed it, nor the local-only privacy line.
		$persona = self::persona();
		return ( $harness ? '<div data-stanpress-ai-harness></div>' : '<div data-stanpress-ai-chat></div>' )
			. '<p class="stanpress-ai-disclosure">'
			. esc_html( $persona['personaName'] )
			. ' is an Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute.</p>'
			. '<p class="stanpress-ai-privacy-disclosure">'
			. esc_html( self::privacy_disclosure( $persona['personaName'] ) )
			. '</p>';
	}

	public static function enqueue_frontend() {
		$s = self::settings();
		if ( empty( $s['widget'] ) || is_admin() ) {
			return;
		}
		wp_enqueue_script(
			'stanpress-ai',
			STANPRESS_AI_URL . 'assets/stanpress-ai.js',
			array(),
			STANPRESS_AI_VERSION,
			true
		);
		wp_add_inline_script(
			'stanpress-ai',
			'window.STANPRESS_AI_KNOWLEDGE = ' . wp_json_encode( self::build_index(), JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT ) . ';',
			'before'
		);
		self::inline_config( 'stanpress-ai' );
	}

	/** Engine autoInit mounts the widget off this <html> attribute. */
	public static function html_attributes( $output ) {
		$s = self::settings();
		if ( ! empty( $s['widget'] ) && ! is_admin() ) {
			$output .= ' data-stanpress-ai-widget';
		}
		return $output;
	}

	public static function body_class( $classes ) {
		$s = self::settings();
		if ( ! empty( $s['widget'] ) && ! is_admin() ) {
			// Engine autoInit reads this attribute via a companion filter
			// on language_attributes in exported documents; in WP preview
			// the widget mounts from the data attribute added below.
			$classes[] = 'stanpress-ai-widget';
		}
		return $classes;
	}

	/* ------------------------------------------------ editor wiring */

	public static function enqueue_editor() {
		$s = self::settings();
		if ( empty( $s['editor'] ) ) {
			return;
		}
		wp_enqueue_script(
			'stanpress-ai-engine',
			STANPRESS_AI_URL . 'assets/stanpress-ai.js',
			array(),
			STANPRESS_AI_VERSION,
			true
		);
		wp_enqueue_script(
			'stanpress-ai-editor',
			STANPRESS_AI_URL . 'assets/editor.js',
			array( 'stanpress-ai-engine', 'wp-plugins', 'wp-edit-post', 'wp-element', 'wp-components', 'wp-data', 'wp-blocks' ),
			STANPRESS_AI_VERSION,
			true
		);
		wp_add_inline_script(
			'stanpress-ai-editor',
			'window.STANPRESS_AI_KNOWLEDGE = ' . wp_json_encode( self::build_index(), JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT ) . ';',
			'before'
		);
		self::inline_config( 'stanpress-ai-editor' );
	}

	/* ------------------------------------------------ knowledge pack */

	/** Extra dev-supplied files in the Knowledge Pack folder. */
	public static function knowledge_pack_files() {
		$files = array();
		if ( ! is_dir( STANPRESS_AI_PACK_DIR ) ) {
			return $files;
		}
		$allowed = array( 'md', 'txt', 'json', 'html', 'htm' );
		$it      = new RecursiveIteratorIterator(
			new RecursiveDirectoryIterator( STANPRESS_AI_PACK_DIR, FilesystemIterator::SKIP_DOTS )
		);
		foreach ( $it as $file ) {
			if ( $file->isFile() && in_array( strtolower( $file->getExtension() ), $allowed, true ) ) {
				$files[] = $file->getPathname();
			}
		}
		sort( $files );
		return $files;
	}

	/** Plain text from a knowledge-pack file (json: values flattened). */
	public static function pack_file_text( $path ) {
		$raw = file_get_contents( $path ); // phpcs:ignore -- local dev-supplied file.
		if ( false === $raw ) {
			return '';
		}
		$ext = strtolower( pathinfo( $path, PATHINFO_EXTENSION ) );
		if ( 'json' === $ext ) {
			$data = json_decode( $raw, true );
			if ( is_array( $data ) ) {
				$parts = array();
				array_walk_recursive(
					$data,
					static function ( $v ) use ( &$parts ) {
						if ( is_string( $v ) ) {
							$parts[] = $v;
						}
					}
				);
				return implode( "\n", $parts );
			}
			return '';
		}
		if ( 'html' === $ext || 'htm' === $ext ) {
			$raw = preg_replace( '#<(script|style)[\s\S]*?</\1>#i', ' ', $raw );
			return trim( wp_strip_all_tags( $raw ) );
		}
		// Markdown/text: drop heading markers and link syntax, keep words.
		$raw = preg_replace( '/\[([^\]]+)\]\([^)]*\)/', '$1', $raw );
		$raw = preg_replace( '/^[#>\-*+]+\s*/m', '', $raw );
		return trim( $raw );
	}

	/**
	 * Build the versioned knowledge index from the entire website
	 * (published pages/posts) + the Knowledge Pack folder. Chunking
	 * mirrors assets/stanpress-ai.js buildIndex (700-char windows).
	 */
	public static function build_index() {
		$s         = self::settings();
		$documents = array();
		$posts     = get_posts(
			array(
				'post_type'      => array( 'page', 'post' ),
				'post_status'    => 'publish',
				'posts_per_page' => -1,
			)
		);
		foreach ( $posts as $post ) {
			$text = trim( wp_strip_all_tags( strip_shortcodes( $post->post_content ) ) );
			if ( '' === $text ) {
				continue;
			}
			$path = get_post_meta( $post->ID, '_stanpress_path', true );
			$documents[] = array(
				'url'    => is_string( $path ) && '' !== $path ? $path : ( get_permalink( $post ) ? get_permalink( $post ) : ( $post->post_name . '.html' ) ),
				'title'  => get_the_title( $post ),
				'source' => 'site',
				'text'   => $text,
			);
		}
		foreach ( self::knowledge_pack_files() as $file ) {
			$text = self::pack_file_text( $file );
			if ( '' === $text ) {
				continue;
			}
			$rel         = ltrim( str_replace( STANPRESS_AI_PACK_DIR, '', $file ), '/' );
			$documents[] = array(
				'url'    => 'knowledge-pack/' . $rel,
				'title'  => basename( $file ),
				'source' => 'knowledge-pack',
				'text'   => $text,
			);
		}
		$chunks = array();
		foreach ( $documents as $doc ) {
			foreach ( self::chunk_text( $doc['text'] ) as $chunk ) {
				$chunks[] = array(
					'url'    => $doc['url'],
					'title'  => $doc['title'],
					'source' => $doc['source'],
					'text'   => $chunk,
				);
			}
		}
		return array(
			'version'   => 1,
			'generator' => 'stanpress-ai',
			'siteName'  => '' !== $s['site_name'] ? $s['site_name'] : get_bloginfo( 'name' ),
			'persona'   => self::persona(),
			'builtAt'   => gmdate( 'c' ),
			'chunks'    => $chunks,
		);
	}

	public static function chunk_text( $text, $max_chars = 700 ) {
		$chunks  = array();
		$current = '';
		foreach ( preg_split( '/\n+/', (string) $text ) as $para ) {
			$para = trim( $para );
			if ( '' === $para ) {
				continue;
			}
			$sentences = preg_split( '/(?<=[.!?])\s+/', $para );
			foreach ( $sentences as $sentence ) {
				$sentence = trim( $sentence );
				if ( '' === $sentence ) {
					continue;
				}
				if ( '' !== $current && strlen( $current ) + strlen( $sentence ) + 1 > $max_chars ) {
					$chunks[] = trim( $current );
					$current  = '';
				}
				$current .= ( '' !== $current ? ' ' : '' ) . $sentence;
				if ( strlen( $current ) >= $max_chars ) {
					$chunks[] = trim( $current );
					$current  = '';
				}
			}
		}
		if ( '' !== trim( $current ) ) {
			$chunks[] = trim( $current );
		}
		return $chunks;
	}

	/* ------------------------------------------------ host contract */

	public static function register_rest() {
		register_rest_route(
			'stanpress-ai/v1',
			'/knowledge',
			array(
				'methods'             => 'GET',
				'permission_callback' => static function () {
					return current_user_can( 'edit_posts' );
				},
				'callback'            => static function () {
					return rest_ensure_response( self::build_index() );
				},
			)
		);
		register_rest_route(
			'stanpress-ai/v1',
			'/status',
			array(
				'methods'             => 'GET',
				'permission_callback' => static function () {
					return current_user_can( 'edit_posts' );
				},
				'callback'            => static function () {
					$index = self::build_index();
					return rest_ensure_response(
						array(
							'active'        => true,
							'version'       => STANPRESS_AI_VERSION,
							'settings'      => self::settings(),
							'chunks'        => count( $index['chunks'] ),
							'pack_files'    => count( self::knowledge_pack_files() ),
						)
					);
				},
			)
		);
	}

	/** Tell the StanPress host export to include the AI assets. */
	public static function site_profile( $profile ) {
		if ( ! is_array( $profile ) ) {
			$profile = array();
		}
		$s                       = self::settings();
		$persona                 = self::persona();
		$profile['stanpress_ai'] = array(
			'active'        => true,
			'version'       => STANPRESS_AI_VERSION,
			'chat_page'     => ! empty( $s['chat_page'] ),
			'widget'        => ! empty( $s['widget'] ),
			'editor'        => ! empty( $s['editor'] ),
			'persona_name'  => $persona['personaName'],
			'persona_voice' => $persona['personaVoice'],
		);
		return $profile;
	}
}

register_activation_hook( __FILE__, array( 'StanPress_AI', 'activate' ) );
StanPress_AI::register_hooks();
