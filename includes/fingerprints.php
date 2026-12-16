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
		'0.71.1' => array(
			'ps' => '850062d3',
			'pa' => 'cf9fffc5',
			'sm' => 'b1cfea12',
			'ss' => '021d5849',
			'rs' => 'a3246367',
			'rl' => '3e60c941',
			'it' => '6fe65381',
			'ia' => '67d15fa4',
			'ip' => '8ca284be',
			'ts' => '4ae1df12',
			'gs' => '532ed86c',
			'nc' => '7b6db07b',
			'sb' => '53a3ff5f',
		),
	);
}
