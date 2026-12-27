<?php
/**
 * Plugin Name:       Orion-Synthexis by STANBEYOND
 * Plugin URI:        https://github.com/PropTheRtRevDrSirStanleyG05/stanpress-beyond
 * Description:       Orion-Synthexis, optional client-side Chimera+Pseudo-AI for static sites: the whole website becomes its knowledge pack, plus an optional Knowledge Pack folder. Adds a full client-side coding harness page (ai-chat.html: three-layer Knowledge Packs, virtual workspace, sandboxed verifier, learned skills), a tiny per-page chat box (summarize/ask), and editor autocorrect/autofill/suggestions. No server, no API keys — everything runs in the visitor's browser.
 * Version:           0.6.12
 * Author:            Stanley Garland (STANBEYOND)
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       stanpress-ai
 * Requires at least: 6.3
 * Tested up to:      7.2
 * Requires PHP:      7.4
 *
 * Works standalone on standard WordPress (Plugins > Orion-Synthexis,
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

define( 'STANPRESS_AI_VERSION', '0.6.12' );
define( 'STANPRESS_AI_DIR', plugin_dir_path( __FILE__ ) );
define( 'STANPRESS_AI_URL', plugin_dir_url( __FILE__ ) );
/** Devs drop extra knowledge files here (md/txt/json/html). */
define( 'STANPRESS_AI_PACK_DIR', WP_CONTENT_DIR . '/stanpress-knowledge-pack' );

class StanPress_AI {

	const OPTION = 'stanpress_ai_settings';

	public static function defaults() {
		return array(
			'enabled'   => true,   // Master toggle (Plugins > Orion-Synthexis).
			'chat_page' => true,   // Standard AI Chat UI page on export.
			'widget'    => true,   // Tiny per-page chat box on exported pages.
			'editor'    => true,   // Autocorrect/autofill/suggestions in Gutenberg.
			'chimera_enabled' => true, // Composed Chimera layer on every answer.
			'chimera_mode' => 'mal',   // Titans mode: mal|mac|mag.
			'jepa_enabled' => true,    // JEPA branch in Chimera (first-class).
			'calculator_grounding_enabled' => true, // Active calculator grounding in Pseudo-AI.
			'reasoning_preset' => '1b', // Recurrent Reasoning Core preset: off|1b|4b|9b (effective compute).
			'sleep_consolidation_enabled' => true, // Idle consolidation + regression gate.
			'uncertainty_router_enabled' => true, // Calibrated preset/escalation router.
			'escalation_enabled' => false, // BYOK/no-auth escalation, OFF by default.
			'escalation_url' => '', // Owner-configured endpoint URL only; keys never stored/exported.
			'proof_trace_enabled' => true, // Proof-carrying answer traces.
			'code_verification_enabled' => true, // Sandboxed code verification loop.
			'code_verify_enabled' => true, // Phase-2 verify modules (12 mechanisms + 18 language adapters, lazy).
			'code_verify_max_ms' => 5000, // Phase-2 verification time budget per code answer.
			'multihop_enabled' => true, // Multi-hop hybrid retrieval.
			'skill_library_enabled' => true, // Verified skill library / macros.
			'frontier_training_enabled' => true, // Frontier-gap round (2026-12-25).
			'webgpu_enabled' => true, // Frontier-gap round (2026-12-25).
			'error_taxonomy_enabled' => true, // Frontier-gap round (2026-12-25).
			'knowledge_coverage_enabled' => true, // Frontier-gap round (2026-12-25).
			'hierarchical_memory_enabled' => true, // Frontier-gap round (2026-12-25).
			'repo_coding_enabled' => true, // Frontier-gap round (2026-12-25).
			'multimodal_enabled' => true, // Frontier-gap round (2026-12-25).
			'weight_editor_enabled' => true, // Weight-Space Editor/Maximizer (idle, gated, rollback).
			'weight_editor_max_evaluations' => 240,
			'weight_editor_max_ms' => 8000,
			'weight_editor_max_delta' => 1.0,
			'chimera_weight_editor_enabled' => true, // Chimera Memory Layer weight programming (per-branch budgets).
			'chimera_weight_branch_budget' => 0.35, // Per-branch delta norm cap.
			'chimera_weight_max_coordinates_per_branch' => 512,
			'failure_curriculum_enabled' => true, // Additions round (2026-12-26).
			'self_consistency_enabled' => true, // Additions round (2026-12-26).
			'citation_verifier_enabled' => true, // Additions round (2026-12-26).
			'golden_regression_enabled' => true, // Additions round (2026-12-26).
			'red_team_enabled' => true, // Additions round (2026-12-26).
			'proof_checker_enabled' => true, // Additions round (2026-12-26).
			'provenance_manifest_enabled' => true, // Additions round (2026-12-26).
			'diagnostics_enabled' => true, // Additions round (2026-12-26).
			'multilingual_enabled' => true, // Additions round (2026-12-26).
			'accessibility_enabled' => true, // Additions round (2026-12-26).
			'site_name'     => '',
			'persona_name'  => 'Orion-Synthexis',
			'persona_voice' => '',
			// Identity defaults; blank = knowledge-pack file or template.
			'soul_md'        => '',
			'memory_md'      => '',
			'personality_md' => '',
		);
	}

	/** Coerce a setting that may be bool, 0/1, or 'false'/'0' string
	 * (restored/hand-edited options): 'false'/'0'/0 are OFF, never
	 * truthy-on. Unrecognized values fall back to the default. */
	public static function coerce_bool( $value, $fallback ) {
		if ( null === $value ) {
			return $fallback;
		}
		if ( is_bool( $value ) ) {
			return $value;
		}
		if ( is_numeric( $value ) ) {
			return 0.0 != (float) $value; // phpcs:ignore -- numeric compare.
		}
		if ( is_string( $value ) ) {
			$v = strtolower( trim( $value ) );
			if ( in_array( $v, array( 'false', '0', 'no', 'off', '' ), true ) ) {
				return false;
			}
			if ( in_array( $v, array( 'true', '1', 'yes', 'on' ), true ) ) {
				return true;
			}
		}
		return $fallback;
	}

	/** Numeric setting with is_numeric guard: arrays/objects from a
	 * restored profile can never TypeError intval()/floatval(). */
	public static function coerce_number( $value, $fallback, $min, $max, $integer = false ) {
		$n = is_numeric( $value ) ? (float) $value : (float) $fallback;
		$n = max( (float) $min, min( (float) $max, $n ) );
		return $integer ? (int) $n : $n;
	}

	/** Escalation URL: http(s) only; javascript:/data: rejected. */
	public static function sanitize_escalation_url( $value ) {
		if ( ! is_string( $value ) || '' === trim( $value ) ) {
			return '';
		}
		$scheme = strtolower( (string) wp_parse_url( trim( $value ), PHP_URL_SCHEME ) );
		if ( ! in_array( $scheme, array( 'http', 'https' ), true ) ) {
			return '';
		}
		return esc_url_raw( trim( $value ), array( 'http', 'https' ) );
	}

	public static function settings() {
		$saved = get_option( self::OPTION, array() );
		$s     = array_merge( self::defaults(), is_array( $saved ) ? $saved : array() );
		// Normalize on read too, so a restored/hand-edited option with
		// 'false' strings or array numerics behaves identically to a
		// Plugins-screen save.
		foreach ( self::defaults() as $key => $default ) {
			if ( is_bool( $default ) ) {
				$s[ $key ] = self::coerce_bool( $s[ $key ] ?? null, $default );
			}
		}
		$s['code_verify_max_ms']            = self::coerce_number( $s['code_verify_max_ms'] ?? null, 5000, 100, 60000, true );
		$s['weight_editor_max_evaluations'] = self::coerce_number( $s['weight_editor_max_evaluations'] ?? null, 240, 1, 5000, true );
		$s['weight_editor_max_ms']          = self::coerce_number( $s['weight_editor_max_ms'] ?? null, 8000, 100, 120000, true );
		$s['weight_editor_max_delta']       = self::coerce_number( $s['weight_editor_max_delta'] ?? null, 1.0, 0.01, 10.0 );
		$s['chimera_weight_branch_budget']  = self::coerce_number( $s['chimera_weight_branch_budget'] ?? null, 0.35, 0.01, 10.0 );
		$s['chimera_weight_max_coordinates_per_branch'] = self::coerce_number( $s['chimera_weight_max_coordinates_per_branch'] ?? null, 512, 1, 8192, true );
		$s['escalation_url'] = self::sanitize_escalation_url( $s['escalation_url'] ?? '' );
		foreach ( array( 'site_name', 'persona_name', 'persona_voice', 'soul_md', 'memory_md', 'personality_md', 'chimera_mode', 'reasoning_preset' ) as $key ) {
			if ( ! is_string( $s[ $key ] ?? null ) ) {
				$s[ $key ] = is_numeric( $s[ $key ] ?? null ) ? (string) $s[ $key ] : '';
			}
		}
		$s['site_name'] = function_exists( 'mb_substr' )
			? mb_substr( $s['site_name'], 0, 200 ) : substr( $s['site_name'], 0, 200 );
		return $s;
	}

	public static function activate() {
		if ( false === get_option( self::OPTION, false ) ) {
			add_option( self::OPTION, self::defaults() );
		}
	}

	public static function register_hooks() {
		add_action( 'admin_menu', array( __CLASS__, 'admin_menu' ) );
		add_filter( 'plugin_action_links_' . plugin_basename( __FILE__ ), array( __CLASS__, 'plugin_action_links' ) );
		add_action( 'admin_init', array( __CLASS__, 'register_settings' ) );
		add_action( 'init', array( __CLASS__, 'register_block' ) );
		add_shortcode( 'stanpress_ai_chat', array( __CLASS__, 'chat_shortcode' ) );
		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'enqueue_frontend' ) );
		add_filter( 'body_class', array( __CLASS__, 'body_class' ) );
		add_filter( 'language_attributes', array( __CLASS__, 'html_attributes' ) );
		add_action( 'enqueue_block_editor_assets', array( __CLASS__, 'enqueue_editor' ) );
		add_action( 'rest_api_init', array( __CLASS__, 'register_rest' ) );
		// Knowledge-index transient invalidation.
		add_action( 'save_post', array( __CLASS__, 'flush_index_cache' ) );
		add_action( 'deleted_post', array( __CLASS__, 'flush_index_cache' ) );
		add_action( 'update_option_' . self::OPTION, array( __CLASS__, 'flush_index_cache' ) );
		// Static export integration: host reads this via stanpress/v1
		// site-profile additions when the plugin is active.
		add_filter( 'stanpress_site_profile', array( __CLASS__, 'site_profile' ) );
	}

	/* ------------------------------------------------ settings UI */

	/** Primary controls live under Plugins (Stanley, 2026-12-20):
	 * the same screen in standard WordPress and in StanPress Beyond's
	 * bundled WP admin. Host Editor UI is a read-only mirror. */
	public static function admin_menu() {
		add_plugins_page(
			__( 'Orion-Synthexis', 'stanpress-ai' ),
			__( 'Orion-Synthexis', 'stanpress-ai' ),
			'manage_options',
			'stanpress-ai',
			array( __CLASS__, 'settings_page' )
		);
	}

	public static function plugin_action_links( $links ) {
		array_unshift(
			$links,
			'<a href="' . esc_url( admin_url( 'plugins.php?page=stanpress-ai' ) ) . '">'
				. esc_html__( 'Settings', 'stanpress-ai' ) . '</a>'
		);
		return $links;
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
		$text  = static function ( $value ) {
			return is_string( $value ) ? $value
				: ( is_numeric( $value ) ? (string) $value : '' );
		};
		$name  = sanitize_text_field( $text( $input['persona_name'] ?? '' ) );
		$voice = sanitize_textarea_field( $text( $input['persona_voice'] ?? '' ) );
		$site  = sanitize_text_field( $text( $input['site_name'] ?? '' ) );
		// Cap lengths (JS re-sanitizes identically); empty name = default.
		$cap   = static function ( $value, $max ) {
			return function_exists( 'mb_substr' )
				? mb_substr( $value, 0, $max ) : substr( $value, 0, $max );
		};
		$name  = $cap( $name, 80 );
		$voice = $cap( $voice, 500 );
		$site  = $cap( $site, 200 );
		$chimera_mode = strtolower( sanitize_text_field( $text( $input['chimera_mode'] ?? 'mal' ) ) );
		if ( ! in_array( $chimera_mode, array( 'mal', 'mac', 'mag' ), true ) ) {
			$chimera_mode = 'mal';
		}
		$reasoning_preset = strtolower( sanitize_text_field( $text( $input['reasoning_preset'] ?? '1b' ) ) );
		if ( ! in_array( $reasoning_preset, array( 'off', '1b', '4b', '9b' ), true ) ) {
			$reasoning_preset = '1b';
		}
		// Checkbox semantics: the form posts a hidden 0 before every
		// checkbox, so an unchecked box arrives as explicit '0' and
		// stays OFF. Feature toggles absent from a partial/programmatic
		// save keep their default ON; master/chat/widget/editor and
		// escalation absent means OFF (form always sends them).
		$feature = static function ( $key ) use ( $input ) {
			return array_key_exists( $key, $input )
				? self::coerce_bool( $input[ $key ], true ) : true;
		};
		$master  = static function ( $key ) use ( $input ) {
			return array_key_exists( $key, $input )
				? self::coerce_bool( $input[ $key ], false ) : false;
		};
		return array(
			'enabled'       => $master( 'enabled' ),
			'chimera_enabled' => $feature( 'chimera_enabled' ),
			'chimera_mode'  => $chimera_mode,
			'jepa_enabled'  => $feature( 'jepa_enabled' ),
			'calculator_grounding_enabled' => $feature( 'calculator_grounding_enabled' ),
			'reasoning_preset' => $reasoning_preset,
			'sleep_consolidation_enabled' => $feature( 'sleep_consolidation_enabled' ),
			'uncertainty_router_enabled' => $feature( 'uncertainty_router_enabled' ),
			'escalation_enabled' => $master( 'escalation_enabled' ),
			'escalation_url' => self::sanitize_escalation_url( $input['escalation_url'] ?? '' ),
			'proof_trace_enabled' => $feature( 'proof_trace_enabled' ),
			'code_verification_enabled' => $feature( 'code_verification_enabled' ),
			'code_verify_enabled' => $feature( 'code_verify_enabled' ),
			'code_verify_max_ms' => self::coerce_number( $input['code_verify_max_ms'] ?? null, 5000, 100, 60000, true ),
			'multihop_enabled' => $feature( 'multihop_enabled' ),
			'skill_library_enabled' => $feature( 'skill_library_enabled' ),
			'multimodal_enabled' => $feature( 'multimodal_enabled' ),
			'weight_editor_enabled' => $feature( 'weight_editor_enabled' ),
			'weight_editor_max_evaluations' => self::coerce_number( $input['weight_editor_max_evaluations'] ?? null, 240, 1, 5000, true ),
			'weight_editor_max_ms' => self::coerce_number( $input['weight_editor_max_ms'] ?? null, 8000, 100, 120000, true ),
			'weight_editor_max_delta' => self::coerce_number( $input['weight_editor_max_delta'] ?? null, 1.0, 0.01, 10.0 ),
			'chimera_weight_editor_enabled' => $feature( 'chimera_weight_editor_enabled' ),
			'chimera_weight_branch_budget' => self::coerce_number( $input['chimera_weight_branch_budget'] ?? null, 0.35, 0.01, 10.0 ),
			'chimera_weight_max_coordinates_per_branch' => self::coerce_number( $input['chimera_weight_max_coordinates_per_branch'] ?? null, 512, 1, 8192, true ),
			'repo_coding_enabled' => $feature( 'repo_coding_enabled' ),
			'hierarchical_memory_enabled' => $feature( 'hierarchical_memory_enabled' ),
			'knowledge_coverage_enabled' => $feature( 'knowledge_coverage_enabled' ),
			'error_taxonomy_enabled' => $feature( 'error_taxonomy_enabled' ),
			'webgpu_enabled' => $feature( 'webgpu_enabled' ),
			'frontier_training_enabled' => $feature( 'frontier_training_enabled' ),
			'failure_curriculum_enabled' => $feature( 'failure_curriculum_enabled' ),
			'self_consistency_enabled' => $feature( 'self_consistency_enabled' ),
			'citation_verifier_enabled' => $feature( 'citation_verifier_enabled' ),
			'golden_regression_enabled' => $feature( 'golden_regression_enabled' ),
			'red_team_enabled' => $feature( 'red_team_enabled' ),
			'proof_checker_enabled' => $feature( 'proof_checker_enabled' ),
			'provenance_manifest_enabled' => $feature( 'provenance_manifest_enabled' ),
			'diagnostics_enabled' => $feature( 'diagnostics_enabled' ),
			'multilingual_enabled' => $feature( 'multilingual_enabled' ),
			'accessibility_enabled' => $feature( 'accessibility_enabled' ),
			'chat_page'     => $master( 'chat_page' ),
			'widget'        => $master( 'widget' ),
			'editor'        => $master( 'editor' ),
			'site_name'     => $site,
			'persona_name'  => ( '' !== trim( $name ) && 'StanPress AI' !== trim( $name ) ) ? trim( $name ) : 'Orion-Synthexis',
			'persona_voice' => trim( preg_replace( '/\s+/', ' ', $voice ) ),
			'soul_md'        => self::sanitize_identity( $input['soul_md'] ?? '' ),
			'memory_md'      => self::sanitize_identity( $input['memory_md'] ?? '' ),
			'personality_md' => self::sanitize_identity( $input['personality_md'] ?? '' ),
		);
	}


	/* ------------------------------------------------ identity files */
	/** SOUL.md = who the AI is; PERSONALITY.md = tone/style traits;
	 * MEMORY.md = durable facts/preferences. Developer defaults:
	 * settings textareas win, then SOUL.md/MEMORY.md/PERSONALITY.md
	 * in the Knowledge Pack folder, then the editable templates.
	 * Visitors override locally in the harness (highest precedence,
	 * browser-only, never harvested). No content/safety filters:
	 * identity steers voice and memory, never gates topics. */
	public static function identity_files() {
		return array(
			'soul'        => 'SOUL.md',
			'memory'      => 'MEMORY.md',
			'personality' => 'PERSONALITY.md',
		);
	}

	public static function identity_templates() {
		return array(
			'soul'        => "# SOUL.md\n\n"
				. "I am Orion-Synthexis, an Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute. I run entirely in your browser — no server, no API keys.\n\n"
				. "## Purpose\n"
				. "- Help with whatever this website and your own Knowledge Packs cover: questions, writing, and code.\n"
				. "- Answer from evidence and cite sources; say plainly when I do not know.\n"
				. "- Be genuinely helpful, not performatively helpful. Skip filler.\n\n"
				. "## Values\n"
				. "- Your packs, chats, workspace, and identity files stay on your device. I never harvest them.\n"
				. "- Show my work: citations, diffs, and verifier results before changes are applied.\n"
				. "- Honest limits over confident invention.\n",
			'memory'      => "# MEMORY.md\n\n"
				. "Durable facts and preferences I should remember across chats on this device. Edit me in the Identity tab, or tell me \"remember that …\" in chat and approve the update.\n\n"
				. "## Facts\n- (nothing yet)\n\n## Preferences\n- (nothing yet)\n",
			'personality' => "# PERSONALITY.md\n\n"
				. "## Tone\n"
				. "- Warm, direct, and plain-spoken.\n"
				. "- Have opinions; explain the reasoning, then let the user decide.\n\n"
				. "## Style\n"
				. "- Prefer short paragraphs and concrete examples over walls of text.\n"
				. "- Use the user's own words for their projects and files.\n",
		);
	}

	public static function sanitize_identity( $value ) {
		$text = is_string( $value ) ? $value : '';
		$text = preg_replace( '/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/', ' ', $text );
		$text = str_replace( array( "\r\n", "\r" ), "\n", $text );
		$text = trim( $text );
		return function_exists( 'mb_substr' )
			? mb_substr( $text, 0, 20000 ) : substr( $text, 0, 20000 );
	}

	/** Effective developer identity for export + inline config. */
	public static function identity() {
		$s         = self::settings();
		$templates = self::identity_templates();
		$out       = array();
		foreach ( self::identity_files() as $key => $file ) {
			$value = self::sanitize_identity( $s[ $key . '_md' ] ?? '' );
			if ( '' === $value ) {
				foreach ( array( $file, strtolower( $file ) ) as $name ) {
					$path = STANPRESS_AI_PACK_DIR . '/' . $name;
					if ( is_file( $path ) ) {
						// Size cap: identity is capped at 20k chars;
						// never read an unbounded file into memory.
						$value = self::sanitize_identity(
							(string) file_get_contents( $path, false, null, 0, 65536 ) // phpcs:ignore -- local dev file.
						);
						break;
					}
				}
			}
			$out[ $key ] = '' !== $value ? $value : trim( $templates[ $key ] );
		}
		return $out;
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
	public static function config_array() {
		$config           = self::persona();
		$config['identity'] = self::identity();
		$settings         = self::settings();
		$config['chimeraEnabled'] = self::coerce_bool( $settings['chimera_enabled'] ?? null, true );
		$config['chimeraMode']    = $settings['chimera_mode'];
		$config['jepaEnabled']    = self::coerce_bool( $settings['jepa_enabled'] ?? null, true );
		$config['calculatorGroundingEnabled'] = self::coerce_bool( $settings['calculator_grounding_enabled'] ?? null, true );
		$config['reasoningPreset'] = $settings['reasoning_preset'];
		$config['sleepConsolidationEnabled'] = self::coerce_bool( $settings['sleep_consolidation_enabled'] ?? null, true );
		$config['uncertaintyRouterEnabled'] = self::coerce_bool( $settings['uncertainty_router_enabled'] ?? null, true );
		$config['escalationEnabled'] = self::coerce_bool( $settings['escalation_enabled'] ?? null, false );
		$config['escalationUrl'] = self::sanitize_escalation_url( $settings['escalation_url'] ?? '' );
		$config['siteName'] = is_string( $settings['site_name'] ?? null ) ? $settings['site_name'] : '';
		$config['proofTraceEnabled'] = self::coerce_bool( $settings['proof_trace_enabled'] ?? null, true );
		$config['codeVerificationEnabled'] = self::coerce_bool( $settings['code_verification_enabled'] ?? null, true );
		$config['codeVerifyEnabled'] = self::coerce_bool( $settings['code_verify_enabled'] ?? null, true );
		$config['codeVerifyMaxMs'] = self::coerce_number( $settings['code_verify_max_ms'] ?? null, 5000, 100, 60000, true );
		$config['multihopEnabled'] = self::coerce_bool( $settings['multihop_enabled'] ?? null, true );
		$config['skillLibraryEnabled'] = self::coerce_bool( $settings['skill_library_enabled'] ?? null, true );
		$config['multimodalEnabled'] = self::coerce_bool( $settings['multimodal_enabled'] ?? null, true );
		$config['weightEditorEnabled'] = self::coerce_bool( $settings['weight_editor_enabled'] ?? null, true );
		$config['weightEditorMaxEvaluations'] = self::coerce_number( $settings['weight_editor_max_evaluations'] ?? null, 240, 1, 5000, true );
		$config['weightEditorMaxMs'] = self::coerce_number( $settings['weight_editor_max_ms'] ?? null, 8000, 100, 120000, true );
		$config['weightEditorMaxDelta'] = self::coerce_number( $settings['weight_editor_max_delta'] ?? null, 1.0, 0.01, 10.0 );
		$config['chimeraWeightEditorEnabled'] = self::coerce_bool( $settings['chimera_weight_editor_enabled'] ?? null, true );
		$config['chimeraWeightBranchBudget'] = self::coerce_number( $settings['chimera_weight_branch_budget'] ?? null, 0.35, 0.01, 10.0 );
		$config['chimeraWeightMaxCoordinatesPerBranch'] = self::coerce_number( $settings['chimera_weight_max_coordinates_per_branch'] ?? null, 512, 1, 8192, true );
		$config['repoCodingEnabled'] = self::coerce_bool( $settings['repo_coding_enabled'] ?? null, true );
		$config['hierarchicalMemoryEnabled'] = self::coerce_bool( $settings['hierarchical_memory_enabled'] ?? null, true );
		$config['knowledgeCoverageEnabled'] = self::coerce_bool( $settings['knowledge_coverage_enabled'] ?? null, true );
		$config['errorTaxonomyEnabled'] = self::coerce_bool( $settings['error_taxonomy_enabled'] ?? null, true );
		$config['webgpuEnabled'] = self::coerce_bool( $settings['webgpu_enabled'] ?? null, true );
		$config['frontierTrainingEnabled'] = self::coerce_bool( $settings['frontier_training_enabled'] ?? null, true );
		$config['failureCurriculumEnabled'] = self::coerce_bool( $settings['failure_curriculum_enabled'] ?? null, true );
		$config['selfConsistencyEnabled'] = self::coerce_bool( $settings['self_consistency_enabled'] ?? null, true );
		$config['citationVerifierEnabled'] = self::coerce_bool( $settings['citation_verifier_enabled'] ?? null, true );
		$config['goldenRegressionEnabled'] = self::coerce_bool( $settings['golden_regression_enabled'] ?? null, true );
		$config['redTeamEnabled'] = self::coerce_bool( $settings['red_team_enabled'] ?? null, true );
		$config['proofCheckerEnabled'] = self::coerce_bool( $settings['proof_checker_enabled'] ?? null, true );
		$config['provenanceManifestEnabled'] = self::coerce_bool( $settings['provenance_manifest_enabled'] ?? null, true );
		$config['diagnosticsEnabled'] = self::coerce_bool( $settings['diagnostics_enabled'] ?? null, true );
		$config['multilingualEnabled'] = self::coerce_bool( $settings['multilingual_enabled'] ?? null, true );
		$config['accessibilityEnabled'] = self::coerce_bool( $settings['accessibility_enabled'] ?? null, true );
		return $config;
	}

	public static function inline_config( $handle ) {
		$config = self::config_array();
		$json = wp_json_encode(
			$config,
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
			<h1><?php esc_html_e( 'Orion-Synthexis by STANBEYOND', 'stanpress-ai' ); ?></h1>
			<p><?php esc_html_e( 'Your whole website becomes the AI\'s knowledge pack. Everything runs client-side in the visitor\'s browser — no server, no API keys, works on free static hosting. Answers cite their source pages and decline honestly when the site does not cover a question.', 'stanpress-ai' ); ?></p>
			<p><?php echo esc_html( self::persona()['personaName'] . ' is an Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute.' ); ?></p>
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
						<th scope="row"><?php esc_html_e( 'Orion-Synthexis', 'stanpress-ai' ); ?></th>
						<td><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[enabled]" value="1" <?php checked( $s['enabled'] ); ?>>
						<?php esc_html_e( 'Enabled — chat page, per-page chat box, editor assistance and static export. Off = zero Orion-Synthexis footprint. This Plugins screen is the source of truth in standard WordPress and StanPress Beyond alike.', 'stanpress-ai' ); ?></label></td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'AI Chat page', 'stanpress-ai' ); ?></th>
						<td><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[chat_page]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[chat_page]" value="1" <?php checked( $s['chat_page'] ); ?>>
						<?php esc_html_e( 'Add a standard AI Chat page (ai-chat.html) to the exported site (StanPress Beyond); on standard WordPress use the shortcode/block below', 'stanpress-ai' ); ?></label></td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'Per-page chat box', 'stanpress-ai' ); ?></th>
						<td><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[widget]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[widget]" value="1" <?php checked( $s['widget'] ); ?>>
						<?php esc_html_e( 'Tiny floating chat box on every page (summarize this page / ask)', 'stanpress-ai' ); ?></label></td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'Editor assistance', 'stanpress-ai' ); ?></th>
						<td><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[editor]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[editor]" value="1" <?php checked( $s['editor'] ); ?>>
						<?php esc_html_e( 'Autocorrect, autofill and suggestions while writing in Gutenberg (accept/dismiss, never auto-applied)', 'stanpress-ai' ); ?></label></td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'Chimera layer', 'stanpress-ai' ); ?></th>
						<td>
							<label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[chimera_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[chimera_enabled]" value="1" <?php checked( ! empty( $s['chimera_enabled'] ) ); ?>>
							<?php esc_html_e( 'Run the composed Chimera layer (LIV, State Matrix, Gated DeltaNet, ROSA, SuLoRA, TTT-E2E, JEPA, Titans) on every answer, trained in the visitor\'s browser. No server, no seeded weights.', 'stanpress-ai' ); ?></label>
							<p><label for="stanpress-ai-chimera-mode"><?php esc_html_e( 'Titans memory mode', 'stanpress-ai' ); ?></label>
							<select id="stanpress-ai-chimera-mode" name="<?php echo esc_attr( self::OPTION ); ?>[chimera_mode]">
								<option value="mal" <?php selected( $s['chimera_mode'], 'mal' ); ?>><?php esc_html_e( 'MAL — memory as layer (Titans branch in the mix)', 'stanpress-ai' ); ?></option>
								<option value="mac" <?php selected( $s['chimera_mode'], 'mac' ); ?>><?php esc_html_e( 'MAC — memory as context', 'stanpress-ai' ); ?></option>
								<option value="mag" <?php selected( $s['chimera_mode'], 'mag' ); ?>><?php esc_html_e( 'MAG — memory as gate', 'stanpress-ai' ); ?></option>
							</select></p>
							<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[jepa_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[jepa_enabled]" value="1" <?php checked( ! empty( $s['jepa_enabled'] ) ); ?>>
							<?php esc_html_e( 'JEPA latent predictor branch (context encoder, EMA target encoder, predictor, SIGReg anti-collapse) inside the Chimera layer', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[calculator_grounding_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[calculator_grounding_enabled]" value="1" <?php checked( ! empty( $s['calculator_grounding_enabled'] ) ); ?>>
							<?php esc_html_e( 'Calculator grounding: the STANBEYOND Labs Calculator runs inside the Pseudo-AI on every answer (exact calculation, verification of numerals, fail-closed on undefined expressions) — not a callable tool', 'stanpress-ai' ); ?></label></p>
						<p><label for="stanpress-ai-reasoning-preset"><?php esc_html_e( 'Recurrent Reasoning Core preset (100M latent reasoning brain, fully client-side, lazy-loaded when chat opens; presets are effective reasoning compute, not stored knowledge)', 'stanpress-ai' ); ?></label>
						<select id="stanpress-ai-reasoning-preset" name="<?php echo esc_attr( self::OPTION ); ?>[reasoning_preset]">
							<option value="off" <?php selected( $s['reasoning_preset'], 'off' ); ?>><?php esc_html_e( 'Off — 100M pure parameters, single pass', 'stanpress-ai' ); ?></option>
							<option value="1b" <?php selected( $s['reasoning_preset'], '1b' ); ?>><?php esc_html_e( '1B — 100M looped to effectively 1B (default)', 'stanpress-ai' ); ?></option>
							<option value="4b" <?php selected( $s['reasoning_preset'], '4b' ); ?>><?php esc_html_e( '4B — 100M looped/branched to effectively 4B', 'stanpress-ai' ); ?></option>
							<option value="9b" <?php selected( $s['reasoning_preset'], '9b' ); ?>><?php esc_html_e( '9B — 100M looped/branched to effectively 9B (deep think, slower)', 'stanpress-ai' ); ?></option>
						</select></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[sleep_consolidation_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[sleep_consolidation_enabled]" value="1" <?php checked( ! empty( $s['sleep_consolidation_enabled'] ) ); ?>>
						<?php esc_html_e( 'Sleep consolidation: idle dedup/contradiction/forgetting/anchor replay with held-out regression gate and rollback', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[uncertainty_router_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[uncertainty_router_enabled]" value="1" <?php checked( ! empty( $s['uncertainty_router_enabled'] ) ); ?>>
						<?php esc_html_e( 'Calibrated uncertainty router: learned preset choice + conformal abstention', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[escalation_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[escalation_enabled]" value="1" <?php checked( ! empty( $s['escalation_enabled'] ) ); ?>>
						<?php esc_html_e( 'Escalation endpoint (OFF by default; configuration only for now — no network call is currently made to this endpoint and visitor questions never leave their browser for escalation; the URL is stored in settings and exported in the AI config, API keys are never stored or exported)', 'stanpress-ai' ); ?></label></p>
						<p><label for="stanpress-ai-escalation-url"><?php esc_html_e( 'Escalation endpoint URL (no key here)', 'stanpress-ai' ); ?></label>
						<input id="stanpress-ai-escalation-url" type="url" class="regular-text" name="<?php echo esc_attr( self::OPTION ); ?>[escalation_url]" value="<?php echo esc_attr( $s['escalation_url'] ); ?>" placeholder="https://…"></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[proof_trace_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[proof_trace_enabled]" value="1" <?php checked( ! empty( $s['proof_trace_enabled'] ) ); ?>>
						<?php esc_html_e( 'Proof-carrying answers: inspectable trace (citations, calculator checks, preset/passes, confidence)', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[code_verification_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[code_verification_enabled]" value="1" <?php checked( ! empty( $s['code_verification_enabled'] ) ); ?>>
						<?php esc_html_e( 'Code verification loop: sandboxed execution + bounded repair, verified label only when tests pass', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[code_verify_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[code_verify_enabled]" value="1" <?php checked( ! empty( $s['code_verify_enabled'] ) ); ?>>
						<?php esc_html_e( 'Phase-2 code verification: 12 mechanisms + dependency/license audit and 18 language adapters on code answers, lazy-loaded only when both code-verification toggles are on (never in the default payload); static-only languages are labeled static-verified at best, never verified', 'stanpress-ai' ); ?></label>
						<label><?php esc_html_e( 'max ms per code answer', 'stanpress-ai' ); ?> <input type="number" min="100" max="60000" name="<?php echo esc_attr( self::OPTION ); ?>[code_verify_max_ms]" value="<?php echo esc_attr( $s['code_verify_max_ms'] ?? 5000 ); ?>"></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[multihop_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[multihop_enabled]" value="1" <?php checked( ! empty( $s['multihop_enabled'] ) ); ?>>
						<?php esc_html_e( 'Multi-hop retrieval: hybrid BM25+vector decomposition with cited evidence chains', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[skill_library_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[skill_library_enabled]" value="1" <?php checked( ! empty( $s['skill_library_enabled'] ) ); ?>>
						<?php esc_html_e( 'Skill library: verified traces become reusable local macros (on-device only)', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[multimodal_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[multimodal_enabled]" value="1" <?php checked( ! empty( $s['multimodal_enabled'] ) ); ?>>
						<?php esc_html_e( 'Multimodal tiny encoders: table/chart/OCR-lite/document/image features, calculator-grounded', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[weight_editor_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[weight_editor_enabled]" value="1" <?php checked( ! empty( $s['weight_editor_enabled'] ) ); ?>>
						<?php esc_html_e( 'Weight-Space Editor/Maximizer: AI edits reasoning/Chimera/Titans/SuLoRA weights in idle sessions, snapshot + canary gate + byte-exact rollback, proof-traced', 'stanpress-ai' ); ?></label></p>
					<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[chimera_weight_editor_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[chimera_weight_editor_enabled]" value="1" <?php checked( ! empty( $s['chimera_weight_editor_enabled'] ) ); ?>>
					<?php esc_html_e( 'Chimera Memory Layer weight programming: explicitly optimize every Chimera memory branch (State Matrix, LIV, TTT-E2E, SuLoRA, ROSA, Gated DeltaNet, Titans MLP, JEPA, mixer gate) against a verified memory objective (recall, delayed recall, contradiction, multi-hop), per-branch delta budgets, canary gate + byte-exact rollback', 'stanpress-ai' ); ?></label></p>
					<p><label><?php esc_html_e( 'Chimera per-branch delta budget (norm cap)', 'stanpress-ai' ); ?> <input type="number" step="0.01" min="0.01" max="10" name="<?php echo esc_attr( self::OPTION ); ?>[chimera_weight_branch_budget]" value="<?php echo esc_attr( $s['chimera_weight_branch_budget'] ?? 0.35 ); ?>"></label>
					<label><?php esc_html_e( 'max edit coordinates per branch', 'stanpress-ai' ); ?> <input type="number" min="1" max="8192" name="<?php echo esc_attr( self::OPTION ); ?>[chimera_weight_max_coordinates_per_branch]" value="<?php echo esc_attr( $s['chimera_weight_max_coordinates_per_branch'] ?? 512 ); ?>"></label></p>
						<p><label><?php esc_html_e( 'Weight editor budget: max evaluations', 'stanpress-ai' ); ?> <input type="number" min="1" max="5000" name="<?php echo esc_attr( self::OPTION ); ?>[weight_editor_max_evaluations]" value="<?php echo esc_attr( $s['weight_editor_max_evaluations'] ?? 240 ); ?>"></label>
						<label><?php esc_html_e( 'max ms', 'stanpress-ai' ); ?> <input type="number" min="100" max="120000" name="<?php echo esc_attr( self::OPTION ); ?>[weight_editor_max_ms]" value="<?php echo esc_attr( $s['weight_editor_max_ms'] ?? 8000 ); ?>"></label>
						<label><?php esc_html_e( 'max delta norm', 'stanpress-ai' ); ?> <input type="number" step="0.01" min="0.01" max="10" name="<?php echo esc_attr( self::OPTION ); ?>[weight_editor_max_delta]" value="<?php echo esc_attr( $s['weight_editor_max_delta'] ?? 1.0 ); ?>"></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[repo_coding_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[repo_coding_enabled]" value="1" <?php checked( ! empty( $s['repo_coding_enabled'] ) ); ?>>
						<?php esc_html_e( 'Repo-level coding loop: multi-file sandboxed repair, only verified patches proposed', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[hierarchical_memory_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[hierarchical_memory_enabled]" value="1" <?php checked( ! empty( $s['hierarchical_memory_enabled'] ) ); ?>>
						<?php esc_html_e( 'Long-document hierarchical memory: section outline/summaries/episodic slots, cited cross-section retrieval', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[knowledge_coverage_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[knowledge_coverage_enabled]" value="1" <?php checked( ! empty( $s['knowledge_coverage_enabled'] ) ); ?>>
						<?php esc_html_e( 'Knowledge coverage: pack ingestion, provenance, delta updates, gap report', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[error_taxonomy_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[error_taxonomy_enabled]" value="1" <?php checked( ! empty( $s['error_taxonomy_enabled'] ) ); ?>>
						<?php esc_html_e( 'Error-taxonomy tooling: local failure classification/report/compare (fixtures only until benchmarking is ordered)', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[webgpu_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[webgpu_enabled]" value="1" <?php checked( ! empty( $s['webgpu_enabled'] ) ); ?>>
						<?php esc_html_e( 'WebGPU reasoning compute when available (honest WASM/JS fallback, attribution states actual path)', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[frontier_training_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[frontier_training_enabled]" value="1" <?php checked( ! empty( $s['frontier_training_enabled'] ) ); ?>>
						<?php esc_html_e( 'Reasoning-core training: synthetic verified curriculum + terms-guarded distillation, idle-time, on-device', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[failure_curriculum_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[failure_curriculum_enabled]" value="1" <?php checked( ! empty( $s['failure_curriculum_enabled'] ) ); ?>>
						<?php esc_html_e( 'Failure-driven curriculum: taxonomy failures become verified training tasks (no benchmark contamination)', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[self_consistency_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[self_consistency_enabled]" value="1" <?php checked( ! empty( $s['self_consistency_enabled'] ) ); ?>>
						<?php esc_html_e( 'Self-consistency voting: latent paths arbitrated by calculator/verifier', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[citation_verifier_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[citation_verifier_enabled]" value="1" <?php checked( ! empty( $s['citation_verifier_enabled'] ) ); ?>>
						<?php esc_html_e( 'Citation verifier: claims checked against cited source spans', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[golden_regression_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[golden_regression_enabled]" value="1" <?php checked( ! empty( $s['golden_regression_enabled'] ) ); ?>>
						<?php esc_html_e( 'Golden regression corpus: canary-gated local regression checks', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[red_team_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[red_team_enabled]" value="1" <?php checked( ! empty( $s['red_team_enabled'] ) ); ?>>
						<?php esc_html_e( 'Internal red-team suite: injection/poisoning/forgery probes as tests', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[proof_checker_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[proof_checker_enabled]" value="1" <?php checked( ! empty( $s['proof_checker_enabled'] ) ); ?>>
						<?php esc_html_e( 'Math proof checker lite: step-by-step derivation verification', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[provenance_manifest_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[provenance_manifest_enabled]" value="1" <?php checked( ! empty( $s['provenance_manifest_enabled'] ) ); ?>>
						<?php esc_html_e( 'Knowledge-pack provenance/licensing manifest', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[diagnostics_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[diagnostics_enabled]" value="1" <?php checked( ! empty( $s['diagnostics_enabled'] ) ); ?>>
						<?php esc_html_e( 'Local-only diagnostics dashboard (nothing leaves the device)', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[multilingual_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[multilingual_enabled]" value="1" <?php checked( ! empty( $s['multilingual_enabled'] ) ); ?>>
						<?php esc_html_e( 'Multilingual NL perception beyond English', 'stanpress-ai' ); ?></label></p>
						<p><label><input type="hidden" name="<?php echo esc_attr( self::OPTION ); ?>[accessibility_enabled]" value="0"><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[accessibility_enabled]" value="1" <?php checked( ! empty( $s['accessibility_enabled'] ) ); ?>>
						<?php esc_html_e( 'Accessibility: keyboard/screen-reader/reduced-motion/contrast', 'stanpress-ai' ); ?></label></p>
						</td>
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

					<?php foreach ( self::identity_files() as $key => $file ) : ?>
					<tr>
						<th scope="row"><label for="stanpress-ai-<?php echo esc_attr( $key ); ?>-md"><?php echo esc_html( $file ); ?></label></th>
						<td>
							<textarea id="stanpress-ai-<?php echo esc_attr( $key ); ?>-md" class="large-text code" rows="8" maxlength="20000"
								name="<?php echo esc_attr( self::OPTION ); ?>[<?php echo esc_attr( $key ); ?>_md]"
								placeholder="<?php echo esc_attr( self::identity_templates()[ $key ] ); ?>"><?php echo esc_textarea( $s[ $key . '_md' ] ); ?></textarea>
							<p class="description">
								<?php
								echo esc_html(
									'soul' === $key
										? __( 'Who the AI is: purpose, values, voice. Blank uses SOUL.md in the Knowledge Pack folder, then the template shown.', 'stanpress-ai' )
										: ( 'memory' === $key
											? __( 'Durable facts/preferences the AI starts with. Blank uses MEMORY.md in the Knowledge Pack folder, then the template. Visitors keep their own MEMORY.md locally — never harvested.', 'stanpress-ai' )
											: __( 'Tone and style traits. Blank uses PERSONALITY.md in the Knowledge Pack folder, then the template shown.', 'stanpress-ai' ) )
								);
								?>
							</p>
							<p>
								<button type="button" class="button stanpress-ai-template" data-target="stanpress-ai-<?php echo esc_attr( $key ); ?>-md"
									data-template="<?php echo esc_attr( self::identity_templates()[ $key ] ); ?>"><?php esc_html_e( 'Load template', 'stanpress-ai' ); ?></button>
								<label class="button"><?php esc_html_e( 'Import .md file…', 'stanpress-ai' ); ?>
									<input type="file" accept=".md,.markdown,.txt" class="stanpress-ai-identity-file"
										data-target="stanpress-ai-<?php echo esc_attr( $key ); ?>-md" hidden>
								</label>
							</p>
						</td>
					</tr>
					<?php endforeach; ?>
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
			<script>
			document.querySelectorAll('.stanpress-ai-template').forEach(function (btn) {
				btn.addEventListener('click', function () {
					document.getElementById(btn.dataset.target).value = btn.dataset.template;
				});
			});
			document.querySelectorAll('.stanpress-ai-identity-file').forEach(function (input) {
				input.addEventListener('change', function () {
					var file = input.files && input.files[0];
					if (!file) return;
					file.text().then(function (text) {
						document.getElementById(input.dataset.target).value = text.slice(0, 20000);
					});
				});
			});
			</script>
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

	/** Phase-2 verify modules are lazy siblings, like the frontier
	 * modules: registered (never enqueued) so WordPress knows the
	 * handles, while the core engine's ensureModules() loads the
	 * files next to stanpress-ai.js only for code answers and only
	 * when both code-verification toggles are on. Registration
	 * alone puts nothing in the default payload. */
	public static function register_lazy_verify_scripts( $core_handle = 'stanpress-ai' ) {
		$s = self::settings();
		if ( empty( $s['enabled'] ) || empty( $s['code_verification_enabled'] )
			|| empty( $s['code_verify_enabled'] ) ) {
			return;
		}
		wp_register_script(
			'stanpress-ai-verify',
			STANPRESS_AI_URL . 'assets/stanpress-ai-verify.js',
			array( $core_handle ),
			STANPRESS_AI_VERSION,
			true
		);
		wp_register_script(
			'stanpress-ai-verify-langs',
			STANPRESS_AI_URL . 'assets/stanpress-ai-verify-langs.js',
			array( $core_handle ),
			STANPRESS_AI_VERSION,
			true
		);
	}

	public static function chat_shortcode( $atts = array() ) {
		if ( empty( self::settings()['enabled'] ) ) {
			return '';
		}
		$atts    = shortcode_atts( array( 'harness' => '' ), is_array( $atts ) ? $atts : array(), 'stanpress_ai_chat' );
		$harness = in_array( strtolower( (string) $atts['harness'] ), array( '1', 'yes', 'true' ), true );
		self::register_lazy_verify_scripts( 'stanpress-ai' );
		wp_enqueue_script(
			'stanpress-ai',
			STANPRESS_AI_URL . 'assets/stanpress-ai.js',
			array(),
			STANPRESS_AI_VERSION,
			true
		);
		self::inline_knowledge( 'stanpress-ai' );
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

	/** Frontend widget: enqueue ONLY the tiny loader. Engine,
	 * knowledge index, and config load on first interaction via
	 * /widget-payload, so ordinary pages carry none of that
	 * payload. Shortcode/block/editor surfaces are explicit
	 * placements and keep direct enqueue. */
	public static function enqueue_frontend() {
		$s = self::settings();
		if ( empty( $s['enabled'] ) || empty( $s['widget'] ) || is_admin() ) {
			return;
		}
		wp_enqueue_script(
			'stanpress-ai-loader',
			STANPRESS_AI_URL . 'assets/stanpress-ai-loader.js',
			array(),
			STANPRESS_AI_VERSION,
			true
		);
		$boot = array(
			'personaName' => self::persona()['personaName'],
			'engineUrl'   => STANPRESS_AI_URL . 'assets/stanpress-ai.js',
			'payloadUrl'  => rest_url( 'stanpress-ai/v1/widget-payload' ),
		);
		$json = wp_json_encode( $boot, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT );
		wp_add_inline_script(
			'stanpress-ai-loader',
			'window.STANPRESS_AI_BOOT = ' . ( false !== $json ? $json : '{}' ) . ';',
			'before'
		);
	}

	/** Engine autoInit mounts the widget off this <html> attribute. */
	public static function html_attributes( $output ) {
		$s = self::settings();
		if ( ! empty( $s['enabled'] ) && ! empty( $s['widget'] ) && ! is_admin() ) {
			$output .= ' data-stanpress-ai-widget';
		}
		return $output;
	}

	public static function body_class( $classes ) {
		$s = self::settings();
		if ( ! empty( $s['enabled'] ) && ! empty( $s['widget'] ) && ! is_admin() ) {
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
		if ( empty( $s['enabled'] ) || empty( $s['editor'] ) ) {
			return;
		}
		self::register_lazy_verify_scripts( 'stanpress-ai-engine' );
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
		self::inline_knowledge( 'stanpress-ai-editor' );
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
		// Per-file cap (256 KiB read): one huge pack file cannot
		// exhaust memory or bloat every page's inline index.
		$raw = file_get_contents( $path, false, null, 0, 262144 ); // phpcs:ignore -- local dev-supplied file.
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

	/** Inline the knowledge index at most once per request, however
	 * many surfaces (widget + shortcode + editor) ask for it. */
	public static function inline_knowledge( $handle ) {
		static $inlined = false;
		if ( $inlined ) {
			return;
		}
		$inlined = true;
		wp_add_inline_script(
			$handle,
			'window.STANPRESS_AI_KNOWLEDGE = ' . wp_json_encode( self::build_index(), JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT ) . ';',
			'before'
		);
	}

	public static function flush_index_cache() {
		if ( function_exists( 'delete_transient' ) ) {
			delete_transient( 'stanpress_ai_index_v1' );
		}
	}

	/**
	 * Build the versioned knowledge index from the entire website
	 * (published pages/posts) + the Knowledge Pack folder. Chunking
	 * mirrors assets/stanpress-ai.js buildIndex (700-char windows).
	 */
	public static function build_index() {
		// Cached (transient, invalidated on post/settings changes):
		// rebuilding the whole-site index on every page load is the
		// expensive path; the inline payload itself is emitted once
		// per request by inline_knowledge().
		if ( function_exists( 'get_transient' ) ) {
			$cached = get_transient( 'stanpress_ai_index_v1' );
			if ( is_array( $cached ) && isset( $cached['chunks'] ) ) {
				return $cached;
			}
		}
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
			if ( preg_match( '#/(soul|memory|personality)\.md$#i', $file )
				&& dirname( $file ) === STANPRESS_AI_PACK_DIR ) {
				continue; // identity layer below, not a generic pack file
			}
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
		$identity  = self::identity();
		$documents = array_merge(
			array_map(
				static function ( $key ) use ( $identity ) {
					return array(
						'url'          => 'identity://' . self::identity_files()[ $key ],
						'title'        => self::identity_files()[ $key ],
						'source'       => 'identity',
						'identityFile' => $key,
						'text'         => $identity[ $key ],
					);
				},
				array_keys( self::identity_files() )
			),
			$documents
		);
		$chunks = array();
		foreach ( $documents as $doc ) {
			foreach ( self::chunk_text( $doc['text'] ) as $chunk ) {
				$row = array(
					'url'    => $doc['url'],
					'title'  => $doc['title'],
					'source' => $doc['source'],
					'text'   => $chunk,
				);
				if ( ! empty( $doc['identityFile'] ) ) {
					$row['identityFile'] = $doc['identityFile'];
				}
				$chunks[] = $row;
			}
		}
		$index = array(
			'version'   => 1,
			'generator' => 'stanpress-ai',
			'siteName'  => '' !== $s['site_name'] ? $s['site_name'] : get_bloginfo( 'name' ),
			'persona'   => self::persona(),
			'identity'  => $identity,
			'builtAt'   => gmdate( 'c' ),
			'chunks'    => $chunks,
		);
		if ( function_exists( 'set_transient' ) ) {
			set_transient( 'stanpress_ai_index_v1', $index, 300 );
		}
		return $index;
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
		// /status exposes full settings (identity MDs, escalation
		// URL): manage_options only, never contributors/authors.
		// /knowledge is the whole-site index + identity: edit_pages
		// minimum (editors/admins), not edit_posts contributors.
		register_rest_route(
			'stanpress-ai/v1',
			'/knowledge',
			array(
				'methods'             => 'GET',
				'permission_callback' => static function () {
					return current_user_can( 'edit_pages' );
				},
				'callback'            => static function () {
					if ( empty( self::settings()['enabled'] ) ) {
						return new WP_Error(
							'stanpress_ai_disabled',
							__( 'Orion-Synthexis is disabled.', 'stanpress-ai' ),
							array( 'status' => 403 )
						);
					}
					return rest_ensure_response( self::build_index() );
				},
			)
		);
		// /widget-payload: same knowledge+config previously inlined
		// on every frontend page, now fetched only on widget
		// interaction. Public because the widget is public and the
		// data was already in page source; gated on enabled+widget
		// so disabling either closes it. /knowledge stays edit_pages.
		register_rest_route(
			'stanpress-ai/v1',
			'/widget-payload',
			array(
				'methods'             => 'GET',
				'permission_callback' => '__return_true',
				'callback'            => static function () {
					$s = self::settings();
					if ( empty( $s['enabled'] ) || empty( $s['widget'] ) ) {
						return new WP_Error(
							'stanpress_ai_disabled',
							__( 'Orion-Synthexis widget is disabled.', 'stanpress-ai' ),
							array( 'status' => 403 )
						);
					}
					return rest_ensure_response(
						array(
							'knowledge' => self::build_index(),
							'config'    => self::config_array(),
						)
					);
				},
			)
		);
		register_rest_route(
			'stanpress-ai/v1',
			'/status',
			array(
				'methods'             => 'GET',
				'permission_callback' => static function () {
					return current_user_can( 'manage_options' );
				},
				'callback'            => static function () {
					$settings = self::settings();
					if ( empty( $settings['enabled'] ) ) {
						// Respect enabled: no settings leak while off.
						return rest_ensure_response(
							array(
								'active'  => false,
								'version' => STANPRESS_AI_VERSION,
							)
						);
					}
					$index = self::build_index();
					return rest_ensure_response(
						array(
							'active'        => true,
							'version'       => STANPRESS_AI_VERSION,
							'settings'      => $settings,
							'chunks'        => count( $index['chunks'] ),
							'pack_files'    => count( self::knowledge_pack_files() ),
						)
					);
				},
			)
		);
	}

	/** Tell the StanPress host export to include the AI assets.
	 * active reflects the enabled toggle (a deactivated/disabled
	 * plugin must read as inactive so the host strips stale export
	 * footprint); every feature toggle and site_name ride along. */
	public static function site_profile( $profile ) {
		if ( ! is_array( $profile ) ) {
			$profile = array();
		}
		$s       = self::settings();
		$persona = self::persona();
		$active  = ! empty( $s['enabled'] );
		$profile['stanpress_ai'] = array(
			'active'        => $active,
			'version'       => STANPRESS_AI_VERSION,
			'chat_page'     => ! empty( $s['chat_page'] ),
			'widget'        => ! empty( $s['widget'] ),
			'editor'        => ! empty( $s['editor'] ),
			'site_name'     => $s['site_name'],
			'persona_name'  => $persona['personaName'],
			'persona_voice' => $persona['personaVoice'],
			'chimera_enabled' => ! empty( $s['chimera_enabled'] ),
			'chimera_mode'  => $s['chimera_mode'],
			'jepa_enabled'  => ! empty( $s['jepa_enabled'] ),
			'calculator_grounding_enabled' => ! empty( $s['calculator_grounding_enabled'] ),
			'reasoning_preset' => $s['reasoning_preset'],
			'sleep_consolidation_enabled' => ! empty( $s['sleep_consolidation_enabled'] ),
			'uncertainty_router_enabled' => ! empty( $s['uncertainty_router_enabled'] ),
			'escalation_enabled' => ! empty( $s['escalation_enabled'] ),
			'escalation_url' => $active ? $s['escalation_url'] : '',
			'proof_trace_enabled' => ! empty( $s['proof_trace_enabled'] ),
			'code_verification_enabled' => ! empty( $s['code_verification_enabled'] ),
			'code_verify_enabled' => ! empty( $s['code_verify_enabled'] ),
			'code_verify_max_ms' => $s['code_verify_max_ms'],
			'multihop_enabled' => ! empty( $s['multihop_enabled'] ),
			'skill_library_enabled' => ! empty( $s['skill_library_enabled'] ),
			'frontier_training_enabled' => ! empty( $s['frontier_training_enabled'] ),
			'webgpu_enabled' => ! empty( $s['webgpu_enabled'] ),
			'error_taxonomy_enabled' => ! empty( $s['error_taxonomy_enabled'] ),
			'knowledge_coverage_enabled' => ! empty( $s['knowledge_coverage_enabled'] ),
			'hierarchical_memory_enabled' => ! empty( $s['hierarchical_memory_enabled'] ),
			'repo_coding_enabled' => ! empty( $s['repo_coding_enabled'] ),
			'multimodal_enabled' => ! empty( $s['multimodal_enabled'] ),
			'weight_editor_enabled' => ! empty( $s['weight_editor_enabled'] ),
			'weight_editor_max_evaluations' => $s['weight_editor_max_evaluations'],
			'weight_editor_max_ms' => $s['weight_editor_max_ms'],
			'weight_editor_max_delta' => $s['weight_editor_max_delta'],
			'chimera_weight_editor_enabled' => ! empty( $s['chimera_weight_editor_enabled'] ),
			'chimera_weight_branch_budget' => $s['chimera_weight_branch_budget'],
			'chimera_weight_max_coordinates_per_branch' => $s['chimera_weight_max_coordinates_per_branch'],
			'failure_curriculum_enabled' => ! empty( $s['failure_curriculum_enabled'] ),
			'self_consistency_enabled' => ! empty( $s['self_consistency_enabled'] ),
			'citation_verifier_enabled' => ! empty( $s['citation_verifier_enabled'] ),
			'golden_regression_enabled' => ! empty( $s['golden_regression_enabled'] ),
			'red_team_enabled' => ! empty( $s['red_team_enabled'] ),
			'proof_checker_enabled' => ! empty( $s['proof_checker_enabled'] ),
			'provenance_manifest_enabled' => ! empty( $s['provenance_manifest_enabled'] ),
			'diagnostics_enabled' => ! empty( $s['diagnostics_enabled'] ),
			'multilingual_enabled' => ! empty( $s['multilingual_enabled'] ),
			'accessibility_enabled' => ! empty( $s['accessibility_enabled'] ),
			// Identity only while active; disabled = nothing to export.
			'soul_md'        => $active ? $s['soul_md'] : '',
			'memory_md'      => $active ? $s['memory_md'] : '',
			'personality_md' => $active ? $s['personality_md'] : '',
			'identity'       => $active ? self::identity() : array(),
		);
		return $profile;
	}

}

register_activation_hook( __FILE__, array( 'StanPress_AI', 'activate' ) );
StanPress_AI::register_hooks();
