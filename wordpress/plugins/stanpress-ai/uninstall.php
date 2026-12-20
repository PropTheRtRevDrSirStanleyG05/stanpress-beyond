<?php
/**
 * Uninstall Orion-Synthexis by STANBEYOND: remove its settings.
 * Visitor Knowledge Packs/chats live only in visitors' browsers and
 * are never stored server-side, so there is nothing else to delete.
 * The optional wp-content/stanpress-knowledge-pack/ folder is
 * user-supplied content and is deliberately left in place.
 *
 * @package StanPressAI
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

delete_option( 'stanpress_ai_settings' );
