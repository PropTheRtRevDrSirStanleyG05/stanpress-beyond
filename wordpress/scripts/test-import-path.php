<?php
/**
 * Standalone regression test for unsafe paths passed to the pages/import REST callback.
 * Run with: php wordpress/scripts/test-import-path.php
 */

define( 'ABSPATH', __DIR__ . '/../' );

class WP_Error {
	private $error_code;

	public function __construct( $code = '', $message = '', $data = null ) {
		$this->error_code = $code;
	}

	public function get_error_code() {
		return $this->error_code;
	}
}

function is_wp_error( $value ) {
	return $value instanceof WP_Error;
}

class StanPress_Test_Request {
	private $params;

	public function __construct( $params ) {
		$this->params = $params;
	}

	public function get_param( $key ) {
		return isset( $this->params[ $key ] ) ? $this->params[ $key ] : null;
	}
}

require_once __DIR__ . '/../overlay/wp-includes/stanpress/export.php';
require_once __DIR__ . '/../overlay/wp-includes/stanpress/import.php';
require_once __DIR__ . '/../overlay/wp-includes/stanpress/rest-routes.php';

$invalid_paths = array(
	'../outside.html',
	'safe/../../outside.html',
	'/absolute.html',
	'C:/outside.html',
	'dir\\outside.html',
);

foreach ( $invalid_paths as $path ) {
	$result = StanPress_REST::import_page(
		new StanPress_Test_Request(
			array(
				'path'  => $path,
				'html'  => '<p>This must not be imported.</p>',
				'title' => 'Unsafe import regression',
			)
		)
	);
	if ( ! is_wp_error( $result ) || 'stanpress_unsafe_path' !== $result->get_error_code() ) {
		throw new RuntimeException( 'The import endpoint accepted unsafe path: ' . $path );
	}
}

echo 'PASS: all unsafe import paths were rejected by the REST callback.' . PHP_EOL;
