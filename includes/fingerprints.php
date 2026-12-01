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
		'0.70.2' => array(
			'ps' => '08990d37',
			'pa' => 'cf9fffc5',
			'sm' => 'b1cfea12',
			'ss' => '021d5849',
			'rs' => 'a3246367',
			'rl' => '3e60c941',
			'it' => '2510481b',
			'ia' => 'b206b68f',
			'ip' => 'de7c179c',
			'ts' => '810f062e',
			'gs' => '532ed86c',
			'nc' => 'c5d907a4',
			'sb' => '53a3ff5f',
		),
	);
}
