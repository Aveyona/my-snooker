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
		'0.74.0' => array(
			'ps' => 'c4e62ba6',
			'pa' => 'cf9fffc5',
			'sm' => 'b1cfea12',
			'ss' => '021d5849',
			'rs' => 'a3246367',
			'rl' => '3e60c941',
			'it' => '9f33821b',
			'ia' => 'afb93688',
			'ip' => '8ec08a82',
			'ts' => 'd78f7957',
			'gs' => 'd84485eb',
			'nc' => '2dc57150',
			'sb' => '53a3ff5f',
		),
	);
}
