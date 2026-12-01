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
		'0.70.1' => array(
			'ps' => 'c9453000',
			'pa' => 'cf9fffc5',
			'sm' => 'b1cfea12',
			'ss' => '021d5849',
			'rs' => 'a3246367',
			'rl' => '3e60c941',
			'it' => '9f33821b',
			'ia' => 'afb93688',
			'ip' => 'ecd30dce',
			'ts' => '57af6ed0',
			'gs' => 'f0895a2e',
			'nc' => 'fb8fefab',
			'sb' => '53a3ff5f',
		),
	);
}
