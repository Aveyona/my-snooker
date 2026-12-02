<?php
/**
 * My Snooker: očakávané odtlačky kódu pre výzvu zo servera (0.40.1). Súbor generuje tools/fingerprints.mjs
 * pri npm run build – needitovať ručne.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

function mysn_fp_expected() {
	return array(
		'0.70.6' => array(
			'ps' => '08990d37',
			'pa' => 'cf9fffc5',
			'sm' => 'b1cfea12',
			'ss' => '021d5849',
			'rs' => 'a3246367',
			'rl' => '3e60c941',
			'it' => '24e566f1',
			'ia' => '16f62b4a',
			'ip' => 'de7c179c',
			'ts' => 'd32e26fb',
			'gs' => '494b9b07',
			'nc' => 'e9d0e6a6',
			'sb' => '53a3ff5f',
		),
	);
}
