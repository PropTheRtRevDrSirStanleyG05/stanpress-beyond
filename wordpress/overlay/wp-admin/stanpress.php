<?php
/**
 * StanPress Beyond — native wp-admin screen (WordPress core overlay).
 *
 * A first-class admin screen at wp-admin/stanpress.php, linked from the
 * core admin menu by wordpress/patches/0002-stanpress-admin-menu.patch.
 * Site profile, CSS/JS injection store, page inventory with static
 * export, and the media hand-off queue — the same data the Tauri host
 * drives over the stanpress/v1 REST namespace, editable by hand here.
 *
 * Core code, not a plugin. See wordpress/README.md.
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
 * @subpackage Administration
 */

require_once __DIR__ . '/admin.php';

if ( ! current_user_can( 'manage_options' ) ) {
	wp_die( esc_html__( 'Sorry, you are not allowed to manage StanPress.' ) );
}

$stanpress_notice = '';

if ( isset( $_SERVER['REQUEST_METHOD'] ) && 'POST' === $_SERVER['REQUEST_METHOD'] ) {
	check_admin_referer( 'stanpress_settings' );

	// phpcs:disable WordPress.Security.ValidatedSanitizedInput -- sanitized in StanPress::update_*().
	$profile_input   = isset( $_POST['profile'] ) && is_array( $_POST['profile'] ) ? wp_unslash( $_POST['profile'] ) : array();
	$injection_input = isset( $_POST['injection'] ) && is_array( $_POST['injection'] ) ? wp_unslash( $_POST['injection'] ) : array();
	// phpcs:enable WordPress.Security.ValidatedSanitizedInput

	StanPress::update_site_profile( $profile_input );
	StanPress::update_injection( $injection_input );
	StanPress::ensure_permalinks();
	$stanpress_notice = __( 'StanPress settings saved.' );
}

$profile   = StanPress::get_site_profile();
$injection = StanPress::get_injection();
$outbox    = StanPress_Media::get_outbox();
$pages     = get_posts(
	array(
		'post_type'      => 'page',
		'post_status'    => 'any',
		'posts_per_page' => -1,
		'orderby'        => 'title',
		'order'          => 'ASC',
	)
);

// Used in the HTML title tag and to highlight the StanPress menu item.
$title       = __( 'StanPress Beyond' );
$parent_file = 'stanpress.php';
require_once ABSPATH . 'wp-admin/admin-header.php';
?>
<div class="wrap">
	<h1>
		<img src="<?php echo esc_url( StanPress::logo_url() ); ?>" alt="" width="40" height="40"
			style="vertical-align: middle; margin-right: 8px;">
		<?php echo esc_html( $title ); ?>
	</h1>
	<p>
		<?php
		printf(
			/* translators: 1: StanPress version, 2: WordPress version. */
			esc_html__( 'StanPress core %1$s on WordPress %2$s. This instance edits your static GitHub site with Gutenberg; publishing happens from the StanPress Beyond app.' ),
			esc_html( StanPress::VERSION ),
			esc_html( get_bloginfo( 'version' ) )
		);
		?>
	</p>
	<p><strong><?php echo esc_html( StanPress::official_editor_line() ); ?></strong></p>

	<?php if ( '' !== $stanpress_notice ) : ?>
		<div class="notice notice-success is-dismissible"><p><?php echo esc_html( $stanpress_notice ); ?></p></div>
	<?php endif; ?>

	<form method="post" action="">
		<?php wp_nonce_field( 'stanpress_settings' ); ?>

		<h2><?php esc_html_e( 'Site profile' ); ?></h2>
		<table class="form-table" role="presentation">
			<?php
			$fields = array(
				'repo_owner'    => __( 'GitHub repo owner' ),
				'repo_name'     => __( 'GitHub repo name' ),
				'branch'        => __( 'Branch' ),
				'publish_dir'   => __( 'Publish directory (repo-relative, blank = root)' ),
				'site_title'    => __( 'Site title' ),
				'site_url'      => __( 'Published site URL' ),
				'ia_identifier' => __( 'Internet Archive item identifier' ),
			);
			foreach ( $fields as $key => $label ) :
				?>
				<tr>
					<th scope="row"><label for="stanpress-profile-<?php echo esc_attr( $key ); ?>"><?php echo esc_html( $label ); ?></label></th>
					<td>
						<input type="text" class="regular-text"
							id="stanpress-profile-<?php echo esc_attr( $key ); ?>"
							name="profile[<?php echo esc_attr( $key ); ?>]"
							value="<?php echo esc_attr( $profile[ $key ] ); ?>">
					</td>
				</tr>
			<?php endforeach; ?>
		</table>

		<h2><?php esc_html_e( 'CSS / JS injection' ); ?></h2>
		<p class="description">
			<?php esc_html_e( 'Site-wide code printed on every exported page (and the local preview). This is your own code for your own static site, stored verbatim.' ); ?>
		</p>
		<table class="form-table" role="presentation">
			<?php
			$code_fields = array(
				'css'       => __( 'CSS' ),
				'js_head'   => __( 'JavaScript (head)' ),
				'js_footer' => __( 'JavaScript (footer)' ),
			);
			foreach ( $code_fields as $key => $label ) :
				?>
				<tr>
					<th scope="row"><label for="stanpress-injection-<?php echo esc_attr( $key ); ?>"><?php echo esc_html( $label ); ?></label></th>
					<td>
						<textarea class="large-text code" rows="8" spellcheck="false"
							id="stanpress-injection-<?php echo esc_attr( $key ); ?>"
							name="injection[<?php echo esc_attr( $key ); ?>]"><?php echo esc_textarea( $injection[ $key ] ); ?></textarea>
					</td>
				</tr>
			<?php endforeach; ?>
		</table>

		<?php submit_button( __( 'Save StanPress settings' ) ); ?>
	</form>

	<h2><?php esc_html_e( 'Pages' ); ?></h2>
	<?php if ( empty( $pages ) ) : ?>
		<p><?php esc_html_e( 'No pages yet. Import your static site from the StanPress Beyond app, or create a page in Gutenberg.' ); ?></p>
	<?php else : ?>
		<table class="widefat striped">
			<thead>
				<tr>
					<th><?php esc_html_e( 'Title' ); ?></th>
					<th><?php esc_html_e( 'Static path' ); ?></th>
					<th><?php esc_html_e( 'Status' ); ?></th>
					<th><?php esc_html_e( 'Actions' ); ?></th>
				</tr>
			</thead>
			<tbody>
				<?php foreach ( $pages as $page ) : ?>
					<tr>
						<td><?php echo esc_html( get_the_title( $page ) ); ?></td>
						<td><code><?php echo esc_html( StanPress_Export::path_for_page( $page ) ); ?></code></td>
						<td><?php echo esc_html( $page->post_status ); ?></td>
						<td>
							<a href="<?php echo esc_url( get_edit_post_link( $page->ID ) ); ?>"><?php esc_html_e( 'Edit in Gutenberg' ); ?></a>
							|
							<a href="<?php echo esc_url( rest_url( StanPress::REST_NAMESPACE . '/pages/' . $page->ID . '/export?document=1' ) ); ?>"><?php esc_html_e( 'Export HTML (JSON)' ); ?></a>
						</td>
					</tr>
				<?php endforeach; ?>
			</tbody>
		</table>
	<?php endif; ?>

	<h2><?php esc_html_e( 'Media hand-off queue' ); ?></h2>
	<p>
		<?php
		printf(
			/* translators: %d: number of queued uploads. */
			esc_html( _n( '%d upload waiting for the app to ship to Internet Archive / GitHub.', '%d uploads waiting for the app to ship to Internet Archive / GitHub.', count( $outbox ) ) ),
			count( $outbox )
		);
		?>
	</p>
	<?php if ( ! empty( $outbox ) ) : ?>
		<ul>
			<?php foreach ( $outbox as $entry ) : ?>
				<li><code><?php echo esc_html( basename( (string) $entry['file'] ) ); ?></code> — <?php echo esc_html( $entry['queued_at'] ); ?></li>
			<?php endforeach; ?>
		</ul>
	<?php endif; ?>
</div>
<?php
require_once ABSPATH . 'wp-admin/admin-footer.php';
